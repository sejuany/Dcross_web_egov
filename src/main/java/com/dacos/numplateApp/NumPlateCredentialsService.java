package com.dacos.numplateApp;

import java.net.URI;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.Semaphore;
import java.util.function.Supplier;
import java.util.regex.Pattern;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.argon2.Argon2PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.dacos.auth.dto.UserDto;
import com.dacos.common.BusinessException;
import com.dacos.numplateApp.mapper.NumPlateCredentialMapper;
import com.dacos.util.CryptoUtils;

/** 신규 탈부착 매니저 계정의 비밀번호와 로그인 세션 버전을 관리한다. */
@Service
public class NumPlateCredentialsService {

    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Set<String> PASSWORD_ADMINS = Set.of("UA", "UC");
    private static final int MIN_PASSWORD_LENGTH = 12;
    private static final int MAX_NEW_PASSWORD_LENGTH = 20;
    private static final int MAX_EXISTING_PASSWORD_LENGTH = 100;
    private static final Pattern UPPERCASE = Pattern.compile("[A-Z]");
    private static final Pattern DIGIT = Pattern.compile("[0-9]");
    private static final Pattern SPECIAL_CHARACTER = Pattern.compile("[\\p{P}\\p{S}]");
    private final NumPlateCredentialMapper mapper;
    private final NumPlateAuthAttempts attempts;
    private final String publicBaseUrl;
    private final Argon2PasswordEncoder encoder = new Argon2PasswordEncoder(16, 32, 1, 19_456, 2);
    // 각 해시 연산이 약 19 MiB를 사용하므로 동시에 실행하는 개수를 제한한다.
    private final Semaphore hashPermits = new Semaphore(Math.clamp(Runtime.getRuntime().availableProcessors(), 2, 8));
    private final String dummyHash = encoder.encode(newToken());

    public NumPlateCredentialsService(NumPlateCredentialMapper mapper, NumPlateAuthAttempts attempts,
            @Value("${numplate.public-base-url:${NUMPLATE_PUBLIC_BASE_URL:https://web.dcross.kr}}") String publicBaseUrl) {
        this.mapper = mapper;
        this.attempts = attempts;
        this.publicBaseUrl = publicBaseUrl;
    }

    UserDto login(String phoneInput, String password, String address) {
        String phone = normalizePhone(phoneInput);
        if (!isPasswordLengthValid(password, MAX_EXISTING_PASSWORD_LENGTH)) throw invalidLogin();
        attempts.login(address, phone);
        List<Map<String, Object>> rows = mapper.findActiveManager(phone);
        Map<String, Object> manager = rows.size() == 1 ? rows.getFirst() : Map.of();
        String hash = passwordHash(manager);
        boolean matches = runHash(() -> encoder.matches(password, hash.isEmpty() ? dummyHash : hash));
        if (hash.isEmpty() || !matches) throw invalidLogin();
        return managerUser(manager);
    }

    UserDto loginByPasskeyHash(String phoneHash) {
        String phone = findPhoneByHash(phoneHash);
        List<Map<String, Object>> managers = phone == null ? List.of() : mapper.findActiveManager(phone);
        if (managers.size() != 1 || passwordHash(managers.getFirst()).isEmpty()) {
            throw new BusinessException("사용 가능한 매니저 계정이 아닙니다. 최초 비밀번호 설정을 확인해 주세요.", 401);
        }
        return managerUser(managers.getFirst());
    }

    public boolean isSessionCurrent(UserDto user) {
        Long version = user.getNumPlateAuthVersion();
        if (version == null) return false;
        List<Long> versions = mapper.findActiveVersions(user.getMPHONE_NO());
        return versions.size() == 1 && version.equals(versions.getFirst());
    }

    /** 등록 완료와 비밀번호 재설정의 계정 잠금 순서를 맞춘다. */
    void lockCurrentSession(UserDto user) {
        List<Map<String, Object>> managers = mapper.lockActiveManager(user.getMPHONE_NO());
        if (managers.size() != 1 || !Objects.equals(user.getNumPlateAuthVersion(), version(managers.getFirst()))) {
            throw new BusinessException("세션이 만료되었습니다. 다시 로그인해 주세요.", 401);
        }
    }

    @Transactional
    public String issuePasswordLink(UserDto issuer, String phoneInput) {
        if (!"dacos".equalsIgnoreCase(issuer.getCOMPANY_ID())
                || issuer.getMEMBER_GB() == null || !PASSWORD_ADMINS.contains(issuer.getMEMBER_GB())
                || issuer.getLOGIN_ID() == null || issuer.getLOGIN_ID().isBlank()) {
            throw new BusinessException("매니저 비밀번호 설정 링크 발급 권한이 없습니다.", 403);
        }
        String phone = normalizePhone(phoneInput);
        URI origin = URI.create(publicBaseUrl.trim());
        if (!"https".equalsIgnoreCase(origin.getScheme()) || origin.getHost() == null
                || origin.getRawUserInfo() != null || origin.getRawQuery() != null || origin.getRawFragment() != null
                || !(origin.getPath().isEmpty() || "/".equals(origin.getPath()))) {
            throw new BusinessException("비밀번호 설정 링크의 공개 HTTPS 서버 주소를 확인해 주세요.", 503);
        }
        List<Map<String, Object>> rows = mapper.lockActiveManager(phone);
        if (rows.size() != 1) throw new BusinessException("휴대폰 번호와 일치하는 활성 매니저 한 명을 찾을 수 없습니다.", 404);

        String token = newToken();
        if (mapper.issuePasswordLink(Map.of("PHONE_HASH", hash(phone), "TOKEN_HASH", hash(token),
                "AUTH_VERSION", version(rows.getFirst()), "ISSUED_BY", issuer.getLOGIN_ID())) != 1) {
            throw new BusinessException("비밀번호 설정 링크를 발급하지 못했습니다.", 409);
        }
        // URL 조각은 브라우저에서 읽으며 서버의 경로와 쿼리 로그로 전송되지 않는다.
        return origin.resolve("/numplateapp/password-reset#token=" + token).toString();
    }

    @Transactional
    public void resetPassword(String token, String password, String confirmation, String address) {
        if (!token.matches("[A-Za-z0-9_-]{43}")) throw invalidLink();
        attempts.reset(address);
        validateNewPassword(password, confirmation);
        String tokenHash = hash(token);
        Map<String, Object> link = mapper.findValidPasswordLink(tokenHash);
        if (link == null) throw invalidLink();
        String phoneHash = Objects.toString(link.get("MANAGER_TEL_HASH"), "");
        String phone = findPhoneByHash(phoneHash);
        if (phone == null) throw invalidLink();

        String encoded = runHash(() -> encoder.encode(password));
        // 발급과 사용에서 매니저를 먼저 잠가 재발급과 비밀번호 변경이 겹쳐도 한 번만 적용한다.
        List<Map<String, Object>> managers = mapper.lockActiveManager(phone);
        if (managers.size() != 1 || version(managers.getFirst()) != version(link)
                || mapper.consumePasswordLink(Map.of("PHONE_HASH", phoneHash, "TOKEN_HASH", tokenHash,
                        "AUTH_VERSION", version(link))) != 1) {
            throw invalidLink();
        }
        updatePassword(phone, version(link), encoded);
        if (passwordHash(managers.getFirst()).isEmpty()) {
            // 기존 4자리 번호로 등록됐을 수 있는 패스키는 최초 해시 비밀번호 설정 시 폐기한다.
            mapper.revokePasskeys(phoneHash);
        }
    }

    @Transactional
    public void changePassword(UserDto user, String current, String password, String confirmation, String address) {
        validateNewPassword(password, confirmation);
        if (!isPasswordLengthValid(current, MAX_EXISTING_PASSWORD_LENGTH)) {
            throw new BusinessException("현재 비밀번호를 확인해 주세요.");
        }
        String phone = user.getMPHONE_NO();
        attempts.login(address, phone);
        List<Map<String, Object>> managers = mapper.findActiveManager(phone);
        if (managers.size() != 1 || !Objects.equals(user.getNumPlateAuthVersion(), version(managers.getFirst()))) {
            throw new BusinessException("세션이 만료되었습니다. 다시 로그인해 주세요.", 401);
        }
        String hash = passwordHash(managers.getFirst());
        if (hash.isEmpty() || !runHash(() -> encoder.matches(current, hash))) {
            throw new BusinessException("현재 비밀번호가 일치하지 않습니다.");
        }
        if (current.equals(password)) throw new BusinessException("현재 비밀번호와 다른 비밀번호를 입력해 주세요.");
        updatePassword(phone, user.getNumPlateAuthVersion(), runHash(() -> encoder.encode(password)));
    }

    private <T> T runHash(Supplier<T> operation) {
        if (!hashPermits.tryAcquire()) {
            throw new BusinessException("인증 요청이 많습니다. 잠시 후 다시 시도해 주세요.", 429);
        }
        try {
            return operation.get();
        } finally {
            hashPermits.release();
        }
    }

    private void updatePassword(String phone, long version, String encoded) {
        if (mapper.updatePassword(Map.of("phone", phone, "AUTH_VERSION", version, "PASSWORD", encoded)) != 1) {
            throw new BusinessException("비밀번호를 변경하지 못했습니다. 다시 시도해 주세요.", 409);
        }
    }

    private String findPhoneByHash(String phoneHash) {
        if (!phoneHash.matches("[a-f0-9]{64}")) return null;
        List<String> phones = mapper.findActiveManagers().stream()
                // 정규화된 전화번호가 NULL인 행은 MyBatis 결과에서 null로 반환될 수 있다.
                .filter(Objects::nonNull)
                .map(row -> Objects.toString(row.get("TEL_NO"), ""))
                .filter(phone -> phone.matches("[0-9]{8,11}") && hash(phone).equals(phoneHash))
                .limit(2).toList();
        return phones.size() == 1 ? phones.getFirst() : null;
    }

    private UserDto managerUser(Map<String, Object> manager) {
        UserDto user = new UserDto();
        String phone = Objects.toString(manager.get("TEL_NO"), "");
        user.setLOGIN_ID(phone);
        user.setLOGIN_GB("NUMPLATE_APP");
        user.setMEMBER_NM(Objects.toString(manager.get("MANAGER_NM"), "번호판 담당자"));
        user.setCOMPANY_ID(Objects.toString(manager.get("COMPANY_ID"), ""));
        user.setCOMPANY_NM(Objects.toString(manager.get("COMPANY_NM"), ""));
        user.setMPHONE_NO(phone);
        user.setUSE_YN("Y");
        user.setNumPlateAuthVersion(version(manager));
        return user;
    }

    private static long version(Map<String, Object> row) {
        return ((Number) row.get("AUTH_VERSION")).longValue();
    }

    private static String passwordHash(Map<String, Object> row) {
        return Objects.toString(row.get("PASSWORD"), "");
    }

    private static String normalizePhone(String input) {
        String phone = input.replaceAll("[() +\\s-]", "");
        if (!phone.matches("[0-9]{8,11}")) {
            throw new BusinessException("휴대폰 번호를 확인해 주세요.");
        }
        return phone;
    }

    private static boolean isPasswordLengthValid(String password, int maxLength) {
        if (password.length() > maxLength * 2 || password.isBlank()) return false;
        int length = password.codePointCount(0, password.length());
        return length >= MIN_PASSWORD_LENGTH && length <= maxLength;
    }

    private static void validateNewPassword(String password, String confirmation) {
        if (!isPasswordLengthValid(password, MAX_NEW_PASSWORD_LENGTH)) {
            throw new BusinessException("새 비밀번호를 12~20자로 입력해 주세요.");
        }
        if (!UPPERCASE.matcher(password).find() || !DIGIT.matcher(password).find()
                || !SPECIAL_CHARACTER.matcher(password).find()) {
            throw new BusinessException("영문 대문자, 숫자, 특수기호를 각각 하나 이상 넣어 주세요.");
        }
        if (!password.equals(confirmation)) throw new BusinessException("새 비밀번호가 일치하지 않습니다.");
    }

    private static String newToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static String hash(String value) {
        return CryptoUtils.encryptSHA256(value);
    }

    private static BusinessException invalidLink() {
        return new BusinessException("비밀번호 설정 링크가 만료되었거나 사용되었습니다. 관리자에게 다시 요청해 주세요.", 400);
    }

    private static BusinessException invalidLogin() {
        return new BusinessException("휴대폰 번호 또는 비밀번호를 확인해 주세요. 최초 설정이나 재설정은 관리자에게 요청해 주세요.", 401);
    }
}
