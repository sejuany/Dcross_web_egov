package com.dacos.numplateApp;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.PosixFileAttributeView;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.sql.Blob;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import com.dacos.auth.dto.UserDto;
import com.dacos.common.BusinessException;
import com.dacos.common.CommonService;
import com.dacos.numplateApp.dto.NumPlateSearchRequest;
import com.dacos.numplateApp.mapper.NumPlateMapper;
import com.dacos.util.CryptoUtils;
import com.fasterxml.jackson.databind.JsonNode;

import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.MemoryCacheImageInputStream;

/**
 * 번호판 앱의 인증, 조회 범위 제한, 입력 검증과 처리 상태 변경을 담당한다.
 * 컨트롤러가 받은 값은 이 계층에서 다시 검증한 뒤 MyBatis 매퍼로 전달한다.
 */
@Service
public class NumPlateService {

    private static final Logger logger = LoggerFactory.getLogger(NumPlateService.class);
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final char[] TOKEN_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789".toCharArray();
    private static final String SHARED_IMAGE_PATH = "/upload/numplate/";
    private final NumPlateMapper numPlateMapper;
    private final CommonService commonService;
    private Path imageDirectory = defaultImageDirectory();
    private String legacyImageBaseUrl = "https://no.dcross.kr";
    private String publicBaseUrl = "https://web.dcross.kr";

    public NumPlateService(NumPlateMapper numPlateMapper, CommonService commonService) {
        this.numPlateMapper = numPlateMapper;
        this.commonService = commonService;
    }

    /** 운영체제 기본값을 사용하되 서버별 경로는 NUMPLATE_IMAGE_DIR로 덮어쓸 수 있다. */
    @Value("${numplate.image-directory:${NUMPLATE_IMAGE_DIR:}}")
    void configureImageDirectory(String configuredDirectory) {
        if (configuredDirectory != null && !configuredDirectory.isBlank()) {
            imageDirectory = Path.of(configuredDirectory).toAbsolutePath().normalize();
        }
    }

    /** 새 서버에 파일이 없을 때 조회할 기존 번호판 서버 주소다. */
    @Value("${numplate.legacy-image-base-url:${NUMPLATE_LEGACY_IMAGE_BASE_URL:https://no.dcross.kr}}")
    void configureLegacyImageBaseUrl(String configuredBaseUrl) {
        if (configuredBaseUrl != null && !configuredBaseUrl.isBlank()) {
            legacyImageBaseUrl = configuredBaseUrl.replaceAll("/+$", "");
        }
    }

    @Value("${numplate.public-base-url:${NUMPLATE_PUBLIC_BASE_URL:https://web.dcross.kr}}")
    void configurePublicBaseUrl(String configuredBaseUrl) {
        if (configuredBaseUrl != null && !configuredBaseUrl.isBlank()) {
            publicBaseUrl = configuredBaseUrl.replaceAll("/+$", "");
        }
    }

    public UserDto loginManager(Map<String, Object> request) {
        String phone = Objects.toString(request.get("phone"), "").replaceAll("[^0-9]", "");
        String password = Objects.toString(request.get("password"), "");
        if (phone.length() < 8 || phone.length() > 11 || password.isBlank() || password.length() > 100) {
            throw new BusinessException("휴대폰 번호 또는 비밀번호를 확인해 주세요.", 401);
        }

        // 비밀번호를 SQL 파라미터나 SQL 로그에 남기지 않고 애플리케이션에서 비교한다.
        List<Map<String, Object>> managers = numPlateMapper.loginManager(Map.of("TEL_NO", phone));
        List<Map<String, Object>> matchedManagers = managers.stream()
                .filter(manager -> passwordMatches(password, Objects.toString(manager.get("ETC6"), "")))
                .toList();
        if (matchedManagers.size() != 1) {
            throw new BusinessException("휴대폰 번호 또는 비밀번호를 확인해 주세요.", 401);
        }

        return managerUser(matchedManagers.get(0), phone);
    }

    /** WebAuthn 서명으로 확인된 휴대폰 해시에 현재 사용 중인 담당자를 연결한다. */
    public UserDto loginManagerByPasskeyHash(String phoneHash) {
        String normalizedPhoneHash = Objects.toString(phoneHash, "").toLowerCase();
        if (!normalizedPhoneHash.matches("[0-9a-f]{64}")) {
            throw new BusinessException("사용 가능한 담당자 계정이 아닙니다.", 401);
        }
        // ponytail: 담당자 수가 커지면 TM_NUM_MANAGER에 인덱스된 TEL_NO_HASH 컬럼을 추가한다.
        List<Map<String, Object>> managers = numPlateMapper.getActiveManagersForPasskey().stream()
                .filter(manager -> normalizedPhoneHash.equals(CryptoUtils.encryptSHA256(
                        Objects.toString(manager.get("TEL_NO"), "").replaceAll("[^0-9]", ""))))
                .toList();
        if (managers.size() != 1) throw new BusinessException("사용 가능한 담당자 계정이 아닙니다.", 401);
        String phone = Objects.toString(managers.get(0).get("TEL_NO"), "").replaceAll("[^0-9]", "");
        if (phone.length() < 8 || phone.length() > 11) {
            throw new BusinessException("사용 가능한 담당자 계정이 아닙니다.", 401);
        }
        return managerUser(managers.get(0), phone);
    }

    private UserDto managerUser(Map<String, Object> manager, String phone) {
        UserDto user = new UserDto();
        user.setLOGIN_ID(Objects.toString(manager.get("TEL_NO"), phone));
        user.setLOGIN_GB("NUMPLATE_APP");
        user.setMEMBER_NM(Objects.toString(manager.get("MANAGER_NM"), "번호판 담당자"));
        user.setCOMPANY_ID(Objects.toString(manager.get("COMPANY_ID"), ""));
        user.setCOMPANY_NM(Objects.toString(manager.get("COMPANY_NM"), ""));
        user.setMPHONE_NO(Objects.toString(manager.get("TEL_NO"), phone));
        user.setUSE_YN("Y");
        return user;
    }

    private boolean passwordMatches(String input, String stored) {
        // 단순 문자열 비교보다 타이밍 차이가 적은 상수 시간 비교를 사용한다.
        return MessageDigest.isEqual(
                input.getBytes(StandardCharsets.UTF_8),
                stored.getBytes(StandardCharsets.UTF_8));
    }

    @Transactional
    public void changeManagerPassword(Map<String, Object> request, UserDto user) {
        Map<String, Object> param = managerParam(user);
        String current = Objects.toString(request.get("currentPassword"), "");
        String next = Objects.toString(request.get("newPassword"), "");
        String confirm = Objects.toString(request.get("confirmPassword"), "");
        if (!next.matches("[0-9]{4}") || !next.equals(confirm)) {
            throw new BusinessException("신규 비밀번호 4자리를 동일하게 입력해 주세요.");
        }
        List<Map<String, Object>> managers = numPlateMapper.loginManager(param);
        if (managers.size() != 1
                || !passwordMatches(current, Objects.toString(managers.get(0).get("ETC6"), ""))) {
            throw new BusinessException("현재 비밀번호가 일치하지 않습니다.", 400);
        }
        if (passwordMatches(current, next)) throw new BusinessException("현재 비밀번호와 다른 번호를 입력해 주세요.");
        param.put("PWD", next);
        if (numPlateMapper.updateManagerPassword(param) != 1) {
            throw new BusinessException("비밀번호를 변경하지 못했습니다.", 409);
        }
    }

    public List<Map<String, Object>> getNumPlateList(NumPlateSearchRequest request) {
        logger.info("[NumPlateService] 번호판 목록 조회");
        return numPlateMapper.getNumPlateList(request);
    }

    public List<Map<String, Object>> getCarPaperList(NumPlateSearchRequest request) {
        return numPlateMapper.getCarPaperList(request);
    }

    public List<Map<String, Object>> getTemporaryNumPlateList(NumPlateSearchRequest request) {
        return numPlateMapper.getTempNumPlateList(request);
    }

    public List<Map<String, Object>> getSupplyList(NumPlateSearchRequest request) {
        return numPlateMapper.getNumPlateSupplyList(request);
    }

    public Map<String, Object> getProcessList(Map<String, Object> request, UserDto user) {
        Map<String, Object> param = managerParam(user);
        boolean dealerManager = "Y".equals(numPlateMapper.selectDealerManager(param));
        String conditionType = Objects.toString(request.get("conditionType"), "");
        if ("MEMBER_NM".equals(conditionType) && !dealerManager) {
            throw new BusinessException("담당 SP명 검색 권한이 없습니다.", 403);
        }
        if (!Set.of("BUY_NM", "CAR_NO", "MEMBER_NM").contains(conditionType)) {
            conditionType = "";
        }
        String keyword = Objects.toString(request.get("keyword"), "").trim();
        if (keyword.length() > 50) throw new BusinessException("검색어는 50자 이하로 입력해 주세요.");
        if (keyword.isEmpty()) conditionType = "";
        String processType = normalizeProcessType(request.get("processType"));
        // 기존 JSP 쿼리의 파라미터명을 유지해 조회 결과와 검색 동작을 동일하게 한다.
        param.put("cOPTION", conditionType);
        param.put("CONDITION", keyword);
        param.put("TODAY", Boolean.TRUE.equals(request.get("todayOnly")) ? "Y" : "");
        param.put("PROCESS_TYPE", processType);
        param.put("DEALER_MANAGER_YN", dealerManager ? "Y" : "N");
        List<Map<String, Object>> rows = numPlateMapper.getProcessList(param).stream().map(row -> {
            Map<String, Object> item = new HashMap<>(row);
            item.put("PROC_ST_NM", processStatusName(item));
            item.put("INSTALL_CHECK", Objects.toString(item.get("SERVICE_ID"), "").startsWith("N")
                    || !Objects.toString(item.get("INSTALL_TM"), "").isBlank() ? "○" : "✘");
            item.put("DEALER_MANAGER_YN", param.get("DEALER_MANAGER_YN"));
            return item;
        }).toList();
        return Map.of("success", true, "list", rows, "dealerManager", dealerManager);
    }

    public List<Map<String, Object>> getOfflineList(Map<String, Object> request, UserDto user) {
        Map<String, Object> param = managerParam(user);
        String government = numPlateMapper.getOfflineGovernment(param);
        if (government == null || government.isBlank()) {
            throw new BusinessException("오프라인 조회 관할이 등록되지 않았습니다. 관리자에게 공통코드 ETC../NUMOFF의 담당자 전화번호·관할 설정을 확인해 주세요.", 403);
        }
        String type = Objects.toString(request.get("conditionType"), "MORTREG_DT");
        if (!Set.of("MORTREG_DT", "CAR_NO", "CARID_NO").contains(type)) type = "MORTREG_DT";
        String keyword = Objects.toString(request.get("keyword"), "").trim();
        if (keyword.length() > 50) throw new BusinessException("검색어는 50자 이하로 입력해 주세요.");
        if ("MORTREG_DT".equals(type)) {
            keyword = keyword.replaceAll("[^0-9]", "");
            if (keyword.isBlank()) keyword = LocalDate.now().format(DateTimeFormatter.BASIC_ISO_DATE);
            if (!keyword.matches("[0-9]{8}")) throw new BusinessException("등록일자를 확인해 주세요.");
        }
        param.put("OFF_GOVT", government);
        param.put("CONDITION", type);
        param.put("INPUT_DATA", keyword);
        return numPlateMapper.getOfflineList(param);
    }

    /** 기존 RegSendList.jsp와 동일한 폐번호판 반납 대상을 조회한다. */
    public List<Map<String, Object>> getReturnList(Map<String, Object> request, UserDto user) {
        Map<String, Object> param = managerParam(user);
        String conditionType = Objects.toString(request.get("conditionType"), "");
        if (!Set.of("BUY_NM", "CAR_NO").contains(conditionType)) conditionType = "";
        String keyword = Objects.toString(request.get("keyword"), "").trim();
        if (keyword.length() > 50) throw new BusinessException("검색어는 50자 이하로 입력해 주세요.");
        if (keyword.isEmpty()) conditionType = "";
        param.put("cOPTION", conditionType);
        param.put("CONDITION", keyword);
        return numPlateMapper.getReturnList(param);
    }

    public Map<String, Object> getReturnDetail(String serviceId, UserDto user) {
        String validated = validateServiceId(serviceId);
        // ponytail: 담당자별 반납목록은 소량이므로 재사용한다. 건수가 커지면 SERVICE_ID 조건 조회로 분리한다.
        return getReturnList(Map.of(), user).stream()
                .filter(row -> validated.equals(Objects.toString(row.get("SERVICE_ID"), "")))
                .findFirst()
                .orElseThrow(() -> new BusinessException("반납 처리 건을 찾을 수 없습니다.", 404));
    }

    /** 반납 사진도 WebP 경로에 저장해 옛 IMAGE5_PATH가 새 BLOB보다 우선 조회되는 것을 방지한다. */
    @Transactional
    public void uploadDisposedPlate(String serviceId, MultipartFile file, UserDto user) {
        Map<String, Object> detail = getReturnDetail(serviceId, user);
        Map<String, Object> param = managerParam(user);
        param.put("SERVICE_ID", detail.get("SERVICE_ID"));
        saveProcessImage(Objects.toString(detail.get("SERVICE_ID"), ""), 5, file);
        if (numPlateMapper.completeDisposedPlate(param) != 1) {
            throw new BusinessException("폐번호판 사진을 저장하지 못했습니다.", 409);
        }
    }

    public Map<String, Object> getProcessDetail(String serviceId, UserDto user) {
        // 접수번호뿐 아니라 로그인 담당자의 휴대폰 번호도 매퍼에 전달해 소유 건만 조회한다.
        Map<String, Object> param = managerParam(user);
        param.put("SERVICE_ID", validateServiceId(serviceId));
        Map<String, Object> found = numPlateMapper.getProcessDetail(param);
        if (found == null) throw new BusinessException("처리 건을 찾을 수 없습니다.", 404);
        Map<String, Object> detail = new HashMap<>(found);
        detail.put("PROC_ST_NM", processStatusName(detail));
        detail.put("CAN_SEARCH_NUMPLATE", canSearchPlate(user));
        return detail;
    }

    /** 기존 AttachController의 사진·카드·서명 진행 상태별 화면 문구를 반환한다. */
    private String processStatusName(Map<String, Object> row) {
        String status = Objects.toString(row.get("PROC_ST"), "");
        String task = Objects.toString(row.get("TASK_CD"), "");
        boolean transfer = Set.of("UTRNS", "RTRNS").contains(task);
        String fixedStatus = switch (status) {
            case "SAV" -> "저장";
            case "RET" -> "반려";
            case "DEL" -> "삭제";
            case "S_RET" -> "심사취소";
            case "S_REQ" -> "심사요청";
            default -> null;
        };
        if (fixedStatus != null) return fixedStatus;
        String name;

        if (imageMissing(row, "IMAGE1")) {
            name = switch (status) {
                case "N_REQ", "N_INS", "N_DLV" -> "번호판처리요청";
                case "P_REQ", "P_END", "PREND", "PBEND" -> "배송요청";
                case "J_ING", "J_END", "P_RET", "A_RET", "END" -> "번호판사진등록요청";
                case "S_END", "D_MAN", "D_ING", "D_PAY", "D_REQ", "D_END", "D_DAC", "D_CON", "J_REQ" ->
                        "Y".equals(Objects.toString(row.get("CARD_YN"), ""))
                                && "N".equals(Objects.toString(row.get("CARD_PAY_YN"), ""))
                                ? "취득세카드납부중" : "번호판사진등록요청";
                case "" -> "지점배송요청"; 
                default -> "처리상태확인요망";
            };
            if ("CB407".equals(Objects.toString(row.get("COMPANY_ID"), ""))) name += "(전시장)";
            return name;
        }

        if (imageMissing(row, "IMAGE4")) {
            if (imageMissing(row, "IMAGE3")) return "번호판사진등록요청";
            if (Set.of("N_REQ", "N_INS", "N_DLV").contains(status)) return "번호판처리요청";
            return transfer ? "서명 진행 전 신분증사진등록요청" : "신분증사진등록요청";
        }

        if (Set.of("S_END", "D_REQ", "D_ING", "D_MAN", "D_PAY", "D_CON", "J_REQ", "J_ING", "J_END", "P_RET", "A_RET", "END")
                .contains(status)) {
            if (transfer) return imageMissing(row, "IMAGE6") ? "서명 진행 요청" : "번호판사진등록완료";
            return "번호판사진등록완료";
        }
        return "처리상태확인요망";
    }

    private boolean imageMissing(Map<String, Object> row, String key) {
        return Objects.toString(row.get(key), "").isBlank()
                && Objects.toString(row.get(key + "_PATH"), "").isBlank();
    }

    /**
     * 기존 JSP의 번호판 선택창 열기/새로고침/검색 동작이다.
     * 프로시저가 반환한 '/' 구분 문자열을 React에서 쓰기 좋은 목록으로 바꾼다.
     */
    @Transactional
    public List<String> getAvailablePlates(String serviceId, Map<String, Object> request, UserDto user) {
        Map<String, Object> detail = getSelectablePlateDetail(serviceId, user);
        Map<String, Object> message = lockPlateMessage(serviceId, user);
        String search = Objects.toString(request.get("searchCarNo"), "").trim();
        if (!search.isEmpty() && !canSearchPlate(user)) {
            throw new BusinessException("번호판 검색 권한이 없습니다.", 403);
        }
        if (!search.matches("[0-9가-힣]{0,12}")) {
            throw new BusinessException("검색할 번호판을 확인해 주세요.");
        }
        if (plateMessageActive(message)) {
            if (!search.isEmpty()) throw new BusinessException("번호 선택 요청을 취소한 후 검색해 주세요.", 409);
            Map<String, Object> param = managerParam(user);
            param.put("SERVICE_ID", serviceId);
            return numPlateMapper.getPendingManagerPlateNumbers(param);
        }

        Map<String, Object> param = plateProcedureParam(detail, user, request, "", 10, search);
        callPlateProcedure(param, detail);
        String result = Objects.toString(param.get("CAR_NO"), "");
        if (result.isBlank() || "APP_AVAIL_ERROR".equals(result)) return List.of();

        List<String> plates = new ArrayList<>();
        for (String plate : result.split("/")) {
            String value = plate.trim();
            if (!value.isEmpty() && !"null".equalsIgnoreCase(value) && plates.size() < 10) plates.add(value);
        }
        return plates;
    }

    /** 선택 번호를 확정한다. selectedPlate가 비어 있으면 화면에 임시 배정된 번호를 모두 해제한다. */
    @Transactional
    public Map<String, Object> savePlate(String serviceId, Map<String, Object> request, UserDto user) {
        Map<String, Object> detail = getSelectablePlateDetail(serviceId, user);
        Map<String, Object> message = lockPlateMessage(serviceId, user);
        String selected = Objects.toString(request.get("selectedPlate"), "").trim();
        if (selected.isEmpty() && "CAN".equals(Objects.toString(message.get("NUM_SELECT_ST"), ""))) {
            Map<String, Object> param = managerParam(user);
            param.put("SERVICE_ID", validateServiceId(serviceId));
            numPlateMapper.releaseManagerPlateMessageCandidates(param);
            return getProcessDetail(serviceId, user);
        }
        if (plateMessageActive(message)) {
            if (selected.isEmpty()) return detail;
            throw new BusinessException("번호 선택 요청을 취소한 후 직접 선택해 주세요.", 409);
        }
        List<String> displayed = plateList(request.get("displayedPlates"));
        if (!selected.isEmpty() && (!selected.matches("[0-9가-힣]{4,12}") || !displayed.contains(selected))) {
            throw new BusinessException("조회한 번호판 중 하나를 선택해 주세요.");
        }

        Map<String, Object> param = plateProcedureParam(detail, user, request, selected, 0, "");
        param.put("PRE_CAR_NO", displayed.stream().filter(plate -> !plate.equals(selected)).reduce("", (a, b) -> a + b + ","));
        callPlateProcedure(param, detail);

        // 기존 앱과 동일하게 관청 원부에도 선택 번호(취소 시 빈 값)를 반영한다.
        Map<String, Object> link = new HashMap<>();
        link.put("SID", "번호판업데이트");
        link.put("REQ_CAR_NO", selected);
        link.put("GOVT_ID", detail.get("GOVT_ID"));
        link.put("NUM_CD", "C");
        link.put("SERVICE_ID", detail.get("SERVICE_ID"));
        JsonNode response = commonService.linkServer(link);
        if (!"0".equals(response.path("errorCode").asText())
                || !"처리성공".equals(response.path("returnMSG").path("message").asText())) {
            throw new BusinessException("관청 번호판 정보 반영에 실패했습니다.", 502);
        }

        param.put("SELECT_CAR_NO", selected);
        if (numPlateMapper.updatePostCarNo(param) != 1) {
            throw new BusinessException("선택 번호판 저장에 실패했습니다.", 409);
        }
        if (!selected.isEmpty()) {
            String kindName = "F".equals(param.get("NUM_KIND")) ? "필름식 번호판" : "페인트식 번호판";
            param.put("MEMO_TX", "\n[매니저앱] " + LocalDateTime.now().format(DateTimeFormatter.ofPattern("MM-dd HH:mm"))
                    + " 수도권 차량 " + kindName + " / " + selected + " 선택");
            numPlateMapper.appendPlateMemo(param);
        }
        return getProcessDetail(serviceId, user);
    }

    public Map<String, Object> getPlateMessageStatus(String serviceId, UserDto user) {
        requirePlateMessageDetail(serviceId, user);
        return plateMessageStatus(serviceId, user);
    }

    @Transactional
    public Map<String, Object> sendPlateMessage(String serviceId, Map<String, Object> request, UserDto user) {
        Map<String, Object> detail = requirePlateMessageDetail(serviceId, user);
        Map<String, Object> locked = lockPlateMessage(serviceId, user);
        if (plateMessageActive(locked)) {
            throw new BusinessException("이미 번호 선택을 요청한 건입니다. 요청취소 후 다시 발송해 주세요.", 409);
        }
        Object supplied = request.get("displayedPlates");
        if (!(supplied instanceof List<?> values) || values.isEmpty() || values.size() > 10) {
            throw new BusinessException("조회한 번호판 1~10개를 확인해 주세요.");
        }
        if (values.stream().anyMatch(value -> !(value instanceof String))) {
            throw new BusinessException("조회한 번호판 목록을 확인해 주세요.");
        }
        List<String> plates = plateList(values);
        if (plates.size() != values.size()) throw new BusinessException("조회한 번호판 목록을 확인해 주세요.");
        String phone = Objects.toString(detail.get("TEL_NO"), "").replaceAll("[^0-9]", "");
        if (!phone.matches("[0-9]{10,11}")) throw new BusinessException("고객 휴대폰 번호를 확인해 주세요.");

        Map<String, Object> param = managerParam(user);
        param.put("SERVICE_ID", validateServiceId(serviceId));
        param.put("NUM_LIST", plates);
        List<Map<String, Object>> candidates = numPlateMapper.lockManagerPlateCandidates(param);
        if (candidates.size() != plates.size() || candidates.stream().anyMatch(row ->
                !"P".equals(Objects.toString(row.get("USE_YN"), ""))
                        || !serviceId.equals(Objects.toString(row.get("SERVICE_ID"), "")))) {
            throw new BusinessException("번호판 배정 상태가 변경되었습니다. 다시 조회해 주세요.", 409);
        }
        String managerPhone = Objects.toString(user.getMPHONE_NO(), "").replaceAll("[^0-9]", "");
        String text = "[" + Objects.toString(detail.get("CAR_NO"), "") + "] 안녕하세요. 자동차온라인등록센터 다코스입니다.\r\n"
                + "신규 번호 선택을 위해 아래 번호목록 중 원하시는 번호를 문자로 회신해 주세요.\r\n\r\n"
                + String.join("\r\n", plates) + "\r\n\r\n"
                + "원하시는 차량번호만 입력해 주세요. 번호 외 다른 글자를 넣으면 선택이 실패할 수 있습니다.\r\n"
                + "발송 후 20분 이내에 결정하여 회신해 주세요. 시간이 지나면 배정되지 않습니다.\r\n"
                + "번호 선택 재요청은 " + Objects.toString(detail.get("INSTALL_NM"), user.getMEMBER_NM())
                + " 매니저 " + managerPhone + "으로 문의해 주세요.\r\n"
                + "재요청 시 원하시는 번호가 다른 고객에게 배정될 수 있습니다. 감사합니다.";
        param.put("CONFIRM_NO", String.join(",", plates) + ",");
        param.put("NUM_SELECT_ST", "REQ");
        param.put("PAY_HP_NO", phone);
        param.put("MSG_TYPE", "3");
        param.put("SUBJECT", "차량 번호 선택");
        param.put("MEMBER_ID", user.getMEMBER_NM());
        param.put("TEXT", text);
        if (numPlateMapper.markManagerPlateCandidatesRequested(param) != plates.size()
                || numPlateMapper.updateManagerPlateMessageState(param) != 1
                || numPlateMapper.insertManagerPlateMessageHistory(param) != 1) {
            throw new BusinessException("번호 선택 요청을 저장하지 못했습니다.", 409);
        }
        Map<String, Object> result = plateMessageStatus(serviceId, user);
        // 회신 배정에 사용하는 기존 발신번호를 보존하고 모든 상태 저장 뒤 같은 트랜잭션에 적재한다.
        if (commonService.sendNumPlateSelectionSms(param) != 1) {
            throw new BusinessException("번호 선택 문자를 발송 대기열에 저장하지 못했습니다.", 409);
        }
        return result;
    }

    @Transactional
    public Map<String, Object> cancelPlateMessage(String serviceId, UserDto user) {
        requirePlateMessageDetail(serviceId, user);
        Map<String, Object> locked = lockPlateMessage(serviceId, user);
        String state = Objects.toString(locked.get("NUM_SELECT_ST"), "");
        if (state.isBlank() || "-".equals(state)) throw new BusinessException("번호 선택 문자 요청 이력이 없습니다.", 409);
        if ("CAN".equals(state)) return plateMessageStatus(serviceId, user);
        Map<String, Object> param = managerParam(user);
        param.put("SERVICE_ID", validateServiceId(serviceId));
        param.put("NUM_SELECT_ST", "CAN");
        param.put("CONFIRM_NO", "");
        numPlateMapper.releaseManagerPlateMessageCandidates(param);
        if (numPlateMapper.updateManagerPlateMessageState(param) != 1) {
            throw new BusinessException("번호 선택 요청을 취소하지 못했습니다.", 409);
        }
        return plateMessageStatus(serviceId, user);
    }

    private Map<String, Object> requirePlateMessageDetail(String serviceId, UserDto user) {
        managerParam(user);
        if (!canSearchPlate(user)) throw new BusinessException("번호 선택 문자 권한이 없습니다.", 403);
        return getSelectablePlateDetail(serviceId, user);
    }

    private Map<String, Object> plateMessageStatus(String serviceId, UserDto user) {
        Map<String, Object> param = managerParam(user);
        param.put("SERVICE_ID", validateServiceId(serviceId));
        Map<String, Object> status = numPlateMapper.getManagerPlateMessageStatus(param);
        if (status == null) throw new BusinessException("번호 선택 상태를 찾을 수 없습니다.", 404);
        return Map.of("NUM_SELECT_ST", Objects.toString(status.get("NUM_SELECT_ST"), "-"),
                "CONFIRM_NO", Objects.toString(status.get("CONFIRM_NO"), ""));
    }

    private Map<String, Object> lockPlateMessage(String serviceId, UserDto user) {
        Map<String, Object> param = managerParam(user);
        param.put("SERVICE_ID", validateServiceId(serviceId));
        Map<String, Object> state = numPlateMapper.lockManagerPlateMessage(param);
        if (state == null) throw new BusinessException("번호판 배정 정보를 찾을 수 없습니다.", 409);
        return state;
    }

    private boolean plateMessageActive(Map<String, Object> state) {
        return Set.of("REQ", "END", "N_END").contains(Objects.toString(state.get("NUM_SELECT_ST"), ""));
    }

    private Map<String, Object> getSelectablePlateDetail(String serviceId, UserDto user) {
        Map<String, Object> detail = getProcessDetail(serviceId, user);
        if (serviceId.startsWith("N") || "Y".equals(Objects.toString(detail.get("ETC5"), ""))
                || !"수도권".equals(Objects.toString(detail.get("SUDO"), ""))
                || !"없음".equals(Objects.toString(detail.get("SONGJANG_NO"), "없음"))) {
            throw new BusinessException("이 처리 건은 번호판을 선택할 수 없습니다.", 409);
        }
        return detail;
    }

    private Map<String, Object> plateProcedureParam(Map<String, Object> detail, UserDto user,
            Map<String, Object> request, String selected, int limit, String search) {
        String numKind = Objects.toString(detail.get("NUM_KIND"), "");
        if (!Set.of("2", "F", "7", "1G", "2G", "3G").contains(numKind)) {
            throw new BusinessException("지원하지 않는 번호판 종류입니다.");
        }
        String carKind = Objects.toString(detail.get("CAR_KD"), "");
        String carKindCode = carKind.startsWith("승합") ? "80" : carKind.startsWith("화물") ? "98" : "70";
        String holeYn = Objects.toString(detail.get("HOLE_YN"), "");
        if (!Set.of("01", "02").contains(holeYn)) {
            throw new BusinessException("번호판 장공 구분을 확인해 주세요.");
        }
        Map<String, Object> param = new HashMap<>();
        param.put("SERVICE_ID", detail.get("SERVICE_ID"));
        param.put("PRE_CAR_NO", plateList(request.get("displayedPlates")).stream().reduce("", (a, b) -> a + b + ","));
        param.put("SELECT_CAR_NO", selected);
        param.put("CONDITION", "");
        param.put("CarKd", carKindCode);
        param.put("HOLE_YN", holeYn);
        param.put("SEAL_YN", Objects.toString(detail.get("SEAL_YN"), ""));
        param.put("NUM_KIND", numKind);
        param.put("MANAGER_HP_NO", managerParam(user).get("TEL_NO"));
        param.put("LIMIT", limit);
        param.put("GUBUN", "수도권");
        param.put("SEARCH_CAR_NO", search);
        param.put("CAR_NO", "");
        return param;
    }

    private void callPlateProcedure(Map<String, Object> param, Map<String, Object> detail) {
        if ("RTRNS".equals(Objects.toString(detail.get("TASK_CD"), ""))) {
            numPlateMapper.getAvailableRentPlates(param);
        } else {
            numPlateMapper.getAvailablePlates(param);
        }
    }

    private List<String> plateList(Object value) {
        if (!(value instanceof List<?> values)) return List.of();
        return values.stream().map(item -> Objects.toString(item, "").trim())
                .filter(item -> item.matches("[0-9가-힣]{4,12}"))
                .distinct().limit(10).toList();
    }

    private boolean canSearchPlate(UserDto user) {
        String phone = Objects.toString(user.getMPHONE_NO(), "").replaceAll("[^0-9]", "");
        return Set.of("28842005", "48906702", "87408370", "77206885", "21869511", "47541327", "83646172")
                .stream().anyMatch(phone::endsWith);
    }

    @Transactional
    public Map<String, Object> requestProcess(String serviceId, Map<String, Object> request, UserDto user) {
        Map<String, Object> detail = getProcessDetail(serviceId, user);
        if (!Boolean.TRUE.equals(request.get("confirmed"))) {
            throw new BusinessException("입력 정보 확인이 필요합니다.");
        }

        Map<String, Object> param = managerParam(user);
        param.put("SERVICE_ID", validateServiceId(serviceId));
        param.put("NUM_MEMO_TX", Objects.toString(request.get("numMemo"), "").trim());

        // 기존 업무 규칙: N 접수는 배송 완료, 그 외 접수는 방문정보 저장 후 심사요청한다.
        boolean delivery = serviceId.startsWith("N");
        if (!delivery && Objects.toString(detail.get("TN_MEMO_TX"), "").contains("#보험")) {
            throw new BusinessException("보험 관련 요청사항을 먼저 확인해 주세요.", 409);
        }
        if (!delivery && !"CB407".equals(Objects.toString(detail.get("COMPANY_ID"), ""))) {
            if (!"Y".equals(Objects.toString(detail.get("READY_YN"), ""))) {
                throw new BusinessException("출발 문자 전송 후 심사요청이 가능합니다.", 409);
            }
            String installDate = Objects.toString(request.get("installDate"), "");
            String installTime = Objects.toString(request.get("installTime"), "");
            validateVisitSchedule(detail, installDate, installTime);
            param.put("INSTALL_DT", installDate);
            param.put("INSTALL_TM", toInstallTime(installTime));
            LocalDateTime scheduled = LocalDateTime.parse(installDate + "T" + installTime);
            if (scheduled.isAfter(LocalDateTime.now().plusMinutes(30))) {
                throw new BusinessException("방문 예정시간 30분 전부터 심사요청이 가능합니다.", 409);
            }
        }
        if (!delivery && !"Y".equals(Objects.toString(detail.get("ETC5"), ""))
                && Objects.toString(detail.get("POST_CAR_NO"), "").isBlank()) {
            throw new BusinessException("신규 번호판이 지정되지 않았습니다.");
        }

        syncMileage(detail, param);
        // 입력 저장과 상태 변경은 함께 성공하거나 함께 롤백되어야 한다.
        numPlateMapper.updateProcessInput(param);
        int count = delivery ? numPlateMapper.completeDelivery(param) : numPlateMapper.requestReview(param);
        if (count != 1) throw new BusinessException("현재 처리상태에서는 요청할 수 없습니다.", 409);
        return getProcessDetail(serviceId, user);
    }

    private void syncMileage(Map<String, Object> detail, Map<String, Object> param) {
        String government = Objects.toString(detail.get("GOVT_ID"), "");
        String carNo = Objects.toString(detail.get("CAR_NO"), "");
        if (commonService == null || government.isBlank() || carNo.isBlank()) return;
        JsonNode response = commonService.linkServer(Map.of(
                "SID", "주행거리확인",
                "GOVT_ID", government,
                "CAR_NO", carNo,
                "RUN_KM", Objects.toString(detail.get("RUN_KM"), "0"),
                "SERVICE_ID", detail.get("SERVICE_ID")));
        JsonNode result = response.path("returnMSG");
        if (!"0".equals(response.path("errorCode").asText())
                || !"UPD".equals(result.path("RESULT_TX").asText())) return;
        String before = Objects.toString(detail.get("RUN_KM"), "0");
        param.put("RUN_KM", result.path("KM").asText(before));
        param.put("MEMO_TX", "주행거리 변경됨 " + before + " → " + param.get("RUN_KM"));
        numPlateMapper.updateRunKmAndMemo(param);
        param.put("CONTENT_TX", "원부보다 낮은 주행거리 수정 완료");
        param.put("GUBUN", "2");
        numPlateMapper.insertBoard(param);
    }

    /** 심사요청과 별개로 방문 예정일과 시간을 먼저 저장한다. */
    @Transactional
    public Map<String, Object> updateInstallSchedule(String serviceId, Map<String, Object> request, UserDto user) {
        if (serviceId.startsWith("N")) {
            throw new BusinessException("신규 배송 건은 방문 일정을 수정할 수 없습니다.", 409);
        }
        Map<String, Object> detail = getProcessDetail(serviceId, user);
        String installDate = Objects.toString(request.get("installDate"), "");
        String installTime = Objects.toString(request.get("installTime"), "");
        validateVisitSchedule(detail, installDate, installTime);

        Map<String, Object> param = managerParam(user);
        param.put("SERVICE_ID", validateServiceId(serviceId));
        param.put("INSTALL_DT", installDate);
        param.put("INSTALL_TM", toInstallTime(installTime));
        if (Boolean.TRUE.equals(request.get("sendSms"))) {
            String smsText = scheduleSmsText(detail, installDate, installTime);
            commonService.sendSms(Map.of(
                    "PAY_HP_NO", Objects.toString(detail.get("TEL_NO"), ""),
                    "TEXT", smsText,
                    "MSG_TYPE", "3",
                    "SUBJECT", "번호판 교체 방문 일정 안내"));
            param.put("INSTALL_SMS_TX", smsText);
        }
        if (numPlateMapper.updateInstallSchedule(param) != 1) {
            throw new BusinessException("방문 일정을 저장하지 못했습니다.", 409);
        }
        return getProcessDetail(serviceId, user);
    }

    private String scheduleSmsText(Map<String, Object> detail, String date, String time) {
        return "%s 차량의 이전등록 및 새 번호판 교체를 위해 %s %s에 %s로 담당 매니저 [%s] 님이 방문할 예정입니다. "
                .formatted(
                        Objects.toString(detail.get("CAR_NO"), ""),
                        date,
                        time,
                        Objects.toString(detail.get("LAST_DELIVERY_ADDR"), ""),
                        Objects.toString(detail.get("INSTALL_NM"), ""))
                + "방문 장소나 시간을 변경하려면 방문 전 1688-6112(내선 1)로 연락해 주세요.";
    }

    /** 심사요청과 별개로 탈부착자 메모를 먼저 저장한다. */
    @Transactional
    public Map<String, Object> updateInstallerMemo(String serviceId, Map<String, Object> request, UserDto user) {
        Map<String, Object> detail = getProcessDetail(serviceId, user);
        if ("CB407".equals(Objects.toString(detail.get("COMPANY_ID"), ""))) {
            throw new BusinessException("이 처리 건은 탈부착자 메모를 수정할 수 없습니다.", 409);
        }
        String memo = Objects.toString(request.get("numMemo"), "").trim();
        if (memo.length() > 1000) throw new BusinessException("탈부착자 메모는 1000자 이하로 입력해 주세요.");

        Map<String, Object> param = managerParam(user);
        param.put("SERVICE_ID", validateServiceId(serviceId));
        param.put("NUM_MEMO_TX", memo);
        if (numPlateMapper.updateInstallerMemo(param) != 1) {
            throw new BusinessException("탈부착자 메모를 저장하지 못했습니다.", 409);
        }
        return getProcessDetail(serviceId, user);
    }

    /** 기존 JSP의 /image.do와 같은 규칙으로 파일 경로와 과거 BLOB 사진을 함께 조회한다. */
    public byte[] getCompatibleProcessImage(String serviceId, int slot) {
        Map<String, Object> param = new HashMap<>();
        param.put("SERVICE_ID", validateServiceId(serviceId));
        param.put("IMAGE_FIELD", imageField(slot));
        Map<String, Object> stored = numPlateMapper.getProcessImage(param);
        String dbPath = stored == null ? "" : Objects.toString(stored.get("IMAGE_PATH"), "");
        //logger.info("[NumPlateImage] lookup serviceId={} slot={} rowFound={} imageDirectory={} dbPath=[{}] imagePathYn={}", serviceId, slot, stored != null, imageDirectory, dbPath.replace('\r', '_').replace('\n', '_'), stored == null ? null : stored.get("IMAGE_PATH_YN"));
        List<String> names = storedImageNames(dbPath, serviceId, slot);
        for (String folder : List.of("", "legacy-numplate/")) {
            int stage = folder.isEmpty() ? 1 : 2;
            for (String name : names) {
                Path candidate = containedImagePath(imageDirectory, folder + name);
                //logger.info("[NumPlateImage] file stage={} serviceId={} slot={} resolvedPath={} regularFile={} readable={}", stage, serviceId, slot, candidate, Files.isRegularFile(candidate), Files.isReadable(candidate));
                if (Files.isRegularFile(candidate)) {
                    try {
                        if (Files.size(candidate) > 20 * 1024 * 1024) throw new BusinessException("사진 용량이 너무 큽니다.");
                        byte[] image = Files.readAllBytes(candidate);
                        if (image.length == 0) continue;
                        //logger.info("[NumPlateImage] READ_OK stage={} serviceId={} slot={} bytes={}", stage, serviceId, slot, image.length);
                        return image;
                    } catch (IOException exception) {
                        logger.warn("[NumPlateImage] READ_FAILED stage={} serviceId={} slot={} path={}; trying next location",
                                stage, serviceId, slot, candidate, exception);
                    }
                }
            }
        }
        byte[] blobImage = readStoredBlob(stored == null ? null : stored.get("IMAGE"));
        if (blobImage != null) {
            //logger.info("[NumPlateImage] BLOB_OK stage=3 serviceId={} slot={} bytes={}", serviceId, slot, blobImage.length);
            return blobImage;
        }
        logger.warn("[NumPlateImage] NOT_FOUND reason=NO_FILE_OR_BLOB serviceId={} slot={}", serviceId, slot);
        throw new BusinessException("사진을 찾을 수 없습니다.", 404);
    }

    /** 새 서버에 파일/BLOB이 없으면 브라우저가 기존 서버로 직접 이동한다. */
    public URI legacyImageUri(String serviceId, int slot) {
        String url = legacyImageBaseUrl + "/image.do?key="
                + URLEncoder.encode(validateServiceId(serviceId), StandardCharsets.UTF_8)
                + "&resize=false&img=" + slot;
        imageField(slot);
        return URI.create(url);
    }

    private byte[] readStoredBlob(Object value) {
        if (value instanceof byte[] image && image.length > 0) return image;
        if (!(value instanceof Blob blob)) return null;
        try {
            long length = blob.length();
            if (length <= 0) return null;
            if (length > 10 * 1024 * 1024) throw new BusinessException("사진 용량이 너무 큽니다.");
            return blob.getBytes(1, (int) length);
        } catch (SQLException exception) {
            throw new BusinessException("사진 BLOB을 읽지 못했습니다.");
        }
    }

    /** processStatus.jsp의 네이티브 Android 촬영을 모바일 웹 파일 입력으로 대체한다. */
    @Transactional
    public Map<String, Object> uploadProcessImage(
            String serviceId, int slot, MultipartFile file, UserDto user) {
        Map<String, Object> detail = getProcessDetail(serviceId, user);
        requirePhotoEditing(detail);
        // 번호판 사진(1~3), 신분증(4), 서명(6) 외의 DB 컬럼 접근을 차단한다.
        if (!Set.of(1, 2, 3, 4, 6).contains(slot)) {
            throw new BusinessException("지원하지 않는 사진 구분입니다.");
        }
        if (slot == 6 && !Set.of("UTRNS", "RTRNS").contains(Objects.toString(detail.get("TASK_CD"), ""))) {
            throw new BusinessException("서명 사진을 등록할 수 없는 처리 건입니다.", 409);
        }
        managerParam(user);
        saveProcessImage(serviceId, slot, file);
        return getProcessDetail(serviceId, user);
    }

    /** 이미지 관리 화면에서 변환한 WebP를 검증·저장하고 슬롯별 부가 상태를 반영한다. */
    @Transactional
    public boolean saveAttachmentImage(
            String serviceId, int slot, MultipartFile file,
            boolean sendDriveReadySms, String workCd, String carNo, String receiveTelNo) {
        String validated = validateServiceId(serviceId);
        saveProcessImage(validated, slot, file);
        if (slot == 5) {
            numPlateMapper.completeDisposedPlate(Map.of("SERVICE_ID", validated));
        }
        if (slot == 3 && sendDriveReadySms) {
            String phone = Objects.toString(receiveTelNo, "").replaceAll("[^0-9]", "");
            String number = Objects.toString(carNo, "").trim();
            if (phone.length() >= 9 && !number.isEmpty()) {
                String workName = "030".equals(workCd) || validated.startsWith("C030") ? "변경등록" : "이전등록";
                String text = "안녕하세요. " + workName + " 위탁업체 ㈜다코스입니다.\r\n"
                        + number + " 차량의 " + workName + " 심사가 완료되어 지금부터 차량 운행이 가능합니다.\r\n"
                        + "감사합니다.\r\n";
                commonService.sendNumPlateSelectionSms(Map.of(
                        "PAY_HP_NO", phone,
                        "TEXT", text,
                        "MSG_TYPE", "3",
                        "SUBJECT", workName + " 운행 가능 안내"));
                if (numPlateMapper.updateReadyYn(Map.of("SERVICE_ID", validated, "READY_YN", "C")) != 1) {
                    throw new BusinessException("운행 가능 상태를 저장하지 못했습니다.", 409);
                }
                return true;
            }
        }
        return false;
    }

    private void requirePhotoEditing(Map<String, Object> detail) {
        String screenStatus = Objects.toString(detail.get("PROC_ST_NM"), "")
                .replace("(임시판)", "").replace("(임시)", "").replace("(전시장)", "");
        if (!Set.of("번호판사진등록요청", "번호판 사진을 다시 등록해 주세요.",
                "신분증사진등록요청", "서명 진행 전 신분증사진등록요청",
                "서명 진행 요청", "번호판사진등록완료").contains(screenStatus)) {
            throw new BusinessException("현재 처리상태에서는 사진을 등록할 수 없습니다.", 409);
        }
    }

    public Map<String, Object> getIdCardUpload(String token) {
        Map<String, Object> target = idCardUploadTarget(token);
        return Map.of(
                "CAR_NO", Objects.toString(target.get("CAR_NO"), ""),
                "UPLOADED", "Y".equals(Objects.toString(target.get("IMAGE4"), "")));
    }

    @Transactional
    public void uploadIdCard(String token, MultipartFile file) {
        Map<String, Object> target = idCardUploadTarget(token);
        if ("Y".equals(Objects.toString(target.get("IMAGE4"), ""))) {
            throw new BusinessException("이미 신분증 사진이 등록되었습니다.", 409);
        }
        saveProcessImage(Objects.toString(target.get("SERVICE_ID"), ""), 4, file);
    }

    private Map<String, Object> idCardUploadTarget(String token) {
        String value = Objects.toString(token, "");
        if (!value.matches("[A-Za-z0-9]{8}")) throw new BusinessException("유효하지 않은 신분증 등록 주소입니다.", 404);
        Map<String, Object> target = numPlateMapper.getIdCardUploadTarget(value);
        if (target == null || !"Y".equals(Objects.toString(target.get("READY_YN"), ""))) {
            throw new BusinessException("신분증을 등록할 수 없는 요청입니다.", 404);
        }
        return target;
    }

    /** 모든 신규 번호판 사진은 검증된 WebP로 저장한다. 과거 JPG/BLOB 조회는 별도로 유지한다. */
    private void saveProcessImage(String serviceId, int slot, MultipartFile file) {
        String field = imageField(slot);
        if (file == null || file.isEmpty()) throw new BusinessException("등록할 사진을 선택해 주세요.");
        if (file.getSize() > 10 * 1024 * 1024) throw new BusinessException("사진은 10MB 이하만 등록할 수 있습니다.");
        byte[] image;
        try {
            image = file.getBytes();
            if (!isWebpImage(image)) throw new IOException("WebP required");
            validateWebp(image); // 브라우저가 보낸 확장자나 MIME만 믿지 않고 실제 디코딩까지 확인한다.
        } catch (IOException | RuntimeException exception) {
            throw new BusinessException("올바른 WebP 사진으로 변환한 뒤 등록해 주세요. 화면을 새로고침하고 다시 시도해 주세요.");
        }

        Map<String, Object> param = new HashMap<>();
        String validatedServiceId = validateServiceId(serviceId);
        // 원본 파일명 대신 접수번호와 사진 슬롯으로 이름을 고정해 같은 슬롯의 재등록 사진을 교체한다.
        String fileName = validatedServiceId + "_" + slot + ".webp";
        Path target = imageDirectory.resolve(fileName).normalize();
        if (!imageDirectory.equals(target.getParent())) throw new BusinessException("잘못된 사진 저장 경로입니다.");
        Path temporary = null;
        try {
            Files.createDirectories(imageDirectory);
            // 파일 쓰기가 끝난 뒤 최종 경로로 교체하기 위해 같은 폴더의 임시 파일을 사용한다.
            String temporaryPrefix = validatedServiceId + "_" + slot + "_";
            if (Files.getFileStore(imageDirectory).supportsFileAttributeView(PosixFileAttributeView.class)) {
                // 기본 임시 파일 권한 0600은 공유 폴더에서 상속받는 ACL의 읽기 권한을 막는다.
                temporary = Files.createTempFile(imageDirectory, temporaryPrefix, ".tmp",
                        PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-rw-r--")));
            } else {
                temporary = Files.createTempFile(imageDirectory, temporaryPrefix, ".tmp");
            }
            Files.write(temporary, image);

            if (Files.getFileAttributeView(temporary, PosixFileAttributeView.class) != null) {
                Files.setPosixFilePermissions(
                        temporary, PosixFilePermissions.fromString("rw-rw-r--"));
            }

            param.put("SERVICE_ID", validatedServiceId);
            param.put("IMAGE_FIELD", field);
            // 서버별 마운트 위치와 무관하게 DB에는 /upload/numplate/ 기준의 공통 경로만 저장한다.
            param.put("IMAGE_PATH", SHARED_IMAGE_PATH + fileName);
            if (numPlateMapper.upsertProcessImagePath(param) != 1) {
                throw new BusinessException("사진을 저장하지 못했습니다.", 409);
            }
            Files.move(temporary, target, StandardCopyOption.REPLACE_EXISTING);
            temporary = null;
        } catch (IOException exception) {
            throw new BusinessException("사진 파일을 저장하지 못했습니다.");
        } finally {
            if (temporary != null) {
                try {
                    Files.deleteIfExists(temporary);
                } catch (IOException exception) {
                    logger.warn("[NumPlateService] 임시 사진 파일 삭제 실패: {}", temporary);
                }
            }
        }
    }

    private List<String> storedImageNames(String dbPath, String serviceId, int slot) {
        if (dbPath.isBlank()) return List.of(serviceId + "_" + slot + ".jpg", serviceId + "_" + slot + ".webp");
        String normalized = dbPath.trim().replace('\\', '/');
        String relative = normalized;
        for (String prefix : new String[] { SHARED_IMAGE_PATH, "/web/upload/numplate/",
                "/app/DaCOS/upload/numplate/", "D:/webapps/upload/numplate/",
                imageDirectory.toString().replace('\\', '/') + "/", "/web/numplate/images/",
                "/app2/numplate/images/", "D:/webapps/numplate/images/" }) {
            if (normalized.startsWith(prefix)) {
                relative = normalized.substring(prefix.length());
                // 과거 Web 사진은 같은 이름의 다른 사진과 섞이지 않도록 출처를 유지한다.
                if ("/web/numplate/images/".equals(prefix)) relative = "legacy-web/" + relative;
                break;
            }
        }
        if (relative.startsWith("legacy-numplate/")) relative = relative.substring("legacy-numplate/".length());
        return List.of(relative);
    }

    private Path containedImagePath(Path root, String relative) {
        for (String segment : relative.split("/", -1)) {
            if (!segment.matches("[A-Za-z0-9._,-]{1,255}") || segment.equals(".") || segment.equals("..")) {
                throw new BusinessException("잘못된 사진 경로입니다.");
            }
        }
        Path candidate = root.resolve(relative).normalize();
        if (!candidate.startsWith(root) || candidate.equals(root)) throw new BusinessException("잘못된 사진 경로입니다.");
        try {
            if (Files.exists(root, LinkOption.NOFOLLOW_LINKS)) {
                Path existing = candidate;
                while (existing != null && !Files.exists(existing, LinkOption.NOFOLLOW_LINKS)) existing = existing.getParent();
                if (existing == null || !existing.toRealPath().startsWith(root.toRealPath())) {
                    throw new BusinessException("잘못된 사진 경로입니다.");
                }
            }
        } catch (IOException exception) {
            throw new BusinessException("사진 경로를 확인하지 못했습니다.");
        }
        return candidate;
    }

    private static boolean isWebpImage(byte[] image) {
        return image.length >= 12 && image[0] == 'R' && image[1] == 'I' && image[2] == 'F' && image[3] == 'F'
                && image[8] == 'W' && image[9] == 'E' && image[10] == 'B' && image[11] == 'P';
    }

    /** 확장자·요청 MIME만 믿지 않고 디코딩한다. 픽셀 제한은 전체 이미지 메모리 할당 전에 확인한다. */
    private static void validateWebp(byte[] image) throws IOException {
        try (var input = new MemoryCacheImageInputStream(new ByteArrayInputStream(image))) {
            Iterator<ImageReader> readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) throw new IOException("WebP reader not found");
            ImageReader reader = readers.next();
            try {
                reader.setInput(input, true, true);
                if (!"webp".equalsIgnoreCase(reader.getFormatName())
                        || (long) reader.getWidth(0) * reader.getHeight(0) > 50_000_000L
                        || reader.read(0) == null) {
                    throw new IOException("Invalid WebP image");
                }
            } finally {
                reader.dispose();
            }
        }
    }

    /** 모든 사진 조회 경로에서 파일 내용과 같은 Content-Type을 반환한다. 기존 JPG/PNG/GIF도 유지한다. */
    public static MediaType imageMediaType(byte[] image) {
        if (isWebpImage(image)) return MediaType.parseMediaType("image/webp");
        if (image.length > 4 && image[0] == (byte) 0x89 && image[1] == 0x50) return MediaType.IMAGE_PNG;
        if (image.length > 3 && image[0] == 'G' && image[1] == 'I' && image[2] == 'F') return MediaType.IMAGE_GIF;
        return MediaType.IMAGE_JPEG;
    }

    private static Path defaultImageDirectory() {
        String path = System.getProperty("os.name", "").startsWith("Windows")
                ? "D:/webapps/upload/numplate" : "/web/upload/numplate";
        return Path.of(path).toAbsolutePath().normalize();
    }

    @Transactional
    public Map<String, Object> depart(String serviceId, UserDto user) {
        Map<String, Object> detail = getProcessDetail(serviceId, user);
        String date = Objects.toString(detail.get("INSTALL_DT"), "");
        String time = Objects.toString(detail.get("INSTALL_TIME"), "")
                + Objects.toString(detail.get("INSTALL_MINUTES"), "");
        if (date.isBlank() || time.length() != 4) throw new BusinessException("방문 예정일과 시간을 먼저 저장해 주세요.");
        if (LocalDate.parse(date).isAfter(LocalDate.now())) {
            throw new BusinessException("방문 예정일 당일부터 출발 처리할 수 있습니다.", 409);
        }
        String token = Objects.toString(detail.get("TOKEN"), "");
        if (token.isBlank()) token = randomToken(8);
        Map<String, Object> param = managerParam(user);
        param.put("SERVICE_ID", validateServiceId(serviceId));
        param.put("READY_YN", "Y");
        param.put("TOKEN", token);
        if (numPlateMapper.updateReadyYn(param) != 1) throw new BusinessException("출발 상태를 저장하지 못했습니다.", 409);

        String phone = Objects.toString(detail.get("TEL_NO"), "").replaceAll("[^0-9]", "");
        if (phone.length() < 9) throw new BusinessException("고객 연락처를 확인해 주세요.");
        String text = "이전등록 신청하신 " + Objects.toString(detail.get("CAR_NO"), "")
                + " 차량의 새 번호판 교체를 위해 " + Objects.toString(detail.get("LAST_DELIVERY_ADDR"), "") + "(으)로\n"
                + "담당매니저 " + Objects.toString(detail.get("INSTALL_NM"), user.getMEMBER_NM()) + "님이 출발하였습니다.\n"
                + "도착 예정 시간 : " + time.substring(0, 2) + "시 " + time.substring(2) + "분\n"
                + "아래 링크에서 주민번호 뒷자리를 가린 신분증 사진을 등록해 주세요.\n"
                + idCardUploadUrl(token);
        commonService.sendSms(Map.of("PAY_HP_NO", phone, "TEXT", text, "MSG_TYPE", "3", "SUBJECT", "번호판 교체 출발 안내"));
        return getProcessDetail(serviceId, user);
    }

    @Transactional
    public void requestCarPaper(String serviceId, Map<String, Object> request, UserDto user) {
        Map<String, Object> detail = getProcessDetail(serviceId, user);
        String type = Objects.toString(request.get("type"), "");
        String destination = Objects.toString(request.get("destination"), "").trim();
        if (!Set.of("SMS", "FAX", "MAIL").contains(type)) throw new BusinessException("등록증 발송 방법을 선택해 주세요.");
        if (destination.length() > 100) throw new BusinessException("수신 정보를 확인해 주세요.");
        if ("MAIL".equals(type)) {
            if (!destination.matches("^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$")) {
                throw new BusinessException("올바른 이메일 주소를 입력해 주세요.");
            }
        } else if (!destination.replaceAll("[^0-9]", "").matches("[0-9]{9,12}")) {
            throw new BusinessException("올바른 전화번호를 입력해 주세요.");
        }

        Map<String, Object> param = managerParam(user);
        param.put("SERVICE_ID", detail.get("SERVICE_ID"));
        param.put("POST_CAR_NO", Objects.toString(detail.get("POST_CAR_NO"), ""));
        param.put("CAR_NO", Objects.toString(detail.get("CAR_NO"), ""));
        param.put("CARP_GB", type);
        param.put("CARP_REQ_NO", destination);
        param.put("INSTALL_NM", Objects.toString(detail.get("INSTALL_NM"), user.getMEMBER_NM()));
        param.put("INSTALL_TEL_NO", managerParam(user).get("TEL_NO"));
        if (numPlateMapper.insertCarPaperRequest(param) != 1) {
            throw new BusinessException("등록증 발송 요청을 저장하지 못했습니다.", 409);
        }
        param.put("CONTENT_TX", switch (type) {
            case "SMS" -> "등록증 문자 발송 요청";
            case "FAX" -> "등록증 팩스 발송 요청";
            default -> "등록증 메일 발송 요청";
        });
        param.put("GUBUN", "2");
        numPlateMapper.insertBoard(param);
    }

    @Transactional
    public void requestIdCard(String serviceId, UserDto user) {
        Map<String, Object> detail = getProcessDetail(serviceId, user);
        if (!"Y".equals(Objects.toString(detail.get("READY_YN"), ""))) {
            throw new BusinessException("출발 처리 후 신분증 등록을 요청해 주세요.", 409);
        }
        String phone = Objects.toString(detail.get("TEL_NO"), "").replaceAll("[^0-9]", "");
        if (phone.length() < 9) throw new BusinessException("고객 연락처를 확인해 주세요.");
        String token = Objects.toString(detail.get("TOKEN"), "");
        if (token.isBlank()) {
            token = randomToken(8);
            Map<String, Object> param = managerParam(user);
            param.put("SERVICE_ID", validateServiceId(serviceId));
            param.put("TOKEN", token);
            if (numPlateMapper.updateProcessToken(param) != 1) throw new BusinessException("신분증 요청 정보를 저장하지 못했습니다.", 409);
        }
        String text = "안녕하세요. 이전등록 대행업체 주식회사 다코스입니다.\n"
                + Objects.toString(detail.get("CAR_NO"), "") + " 고객님의 신분증 사진 등록이 필요합니다.\n"
                + "주민번호 뒷자리를 가린 후 아래 주소에서 등록해 주세요.\n"
                + idCardUploadUrl(token);
        commonService.sendSms(Map.of("PAY_HP_NO", phone, "TEXT", text, "MSG_TYPE", "3", "SUBJECT", "신분증 등록 요청"));
    }

    private String idCardUploadUrl(String token) {
        return publicBaseUrl + "/numplateapp/id-card?token="
                + URLEncoder.encode(token, StandardCharsets.UTF_8);
    }

    @Transactional
    public Map<String, Object> cancelReview(String serviceId, Map<String, Object> request, UserDto user) {
        Map<String, Object> detail = getProcessDetail(serviceId, user);
        if (!"S_REQ".equals(Objects.toString(detail.get("PROC_ST"), ""))) {
            throw new BusinessException("심사요청 상태에서만 취소할 수 있습니다.", 409);
        }
        String reason = Objects.toString(request.get("reason"), "").trim();
        if (reason.length() < 2 || reason.length() > 500) throw new BusinessException("심사취소 사유를 2~500자로 입력해 주세요.");
        boolean hasDate = request.containsKey("installDate");
        boolean hasTime = request.containsKey("installTime");
        if (hasDate != hasTime) throw new BusinessException("재방문 일자와 시간을 함께 입력해 주세요.");
        String date = hasDate ? Objects.toString(request.get("installDate"), "")
                : Objects.toString(detail.get("INSTALL_DT"), "");
        String time = hasTime ? Objects.toString(request.get("installTime"), "") : savedInstallTime(detail);
        if (hasDate) validateVisitSchedule(detail, date, time);
        Object customerPaid = request.getOrDefault("customerPaid", Boolean.TRUE);
        if (!(customerPaid instanceof Boolean)) throw new BusinessException("고객 부담 여부를 선택해 주세요.");
        Map<String, Object> param = managerParam(user);
        param.put("SERVICE_ID", validateServiceId(serviceId));
        param.put("MEMO_TX", "\n" + user.getMEMBER_NM() + " 매니저 "
                + LocalDateTime.now().format(DateTimeFormatter.ofPattern("MM-dd HH:mm"))
                + " > 심사취소 요청 " + (Boolean.TRUE.equals(customerPaid) ? "고객 부담" : "고객 미부담")
                + " // 반려사유 : " + reason);
        if (numPlateMapper.cancelReview(param) != 1) throw new BusinessException("심사취소 처리에 실패했습니다.", 409);
        numPlateMapper.appendReviewCancelMemo(param);
        numPlateMapper.appendReviewCancelTrnsMemo(param);
        param.put("INSTALL_DT", date);
        param.put("INSTALL_TM", toInstallTime(time));
        if (numPlateMapper.updateCancelSchedule(param) != 1) {
            throw new BusinessException("재방문 일정을 저장하지 못했습니다.", 409);
        }
        param.put("CONTENT_TX", "번호변경건 심사취소 - 관청에 반려 요청 필요");
        param.put("GUBUN", "RENT");
        numPlateMapper.insertBoard(param);
        return getProcessDetail(serviceId, user);
    }

    @Transactional
    public void completePhotos(String serviceId, UserDto user) {
        Map<String, Object> detail = getProcessDetail(serviceId, user);
        requirePhotoEditing(detail);
        if (imageMissing(detail, "IMAGE1") || imageMissing(detail, "IMAGE2")
                || imageMissing(detail, "IMAGE3") || imageMissing(detail, "IMAGE4")) {
            throw new BusinessException("필수 사진을 모두 등록해 주세요.");
        }
        if (Set.of("UTRNS", "RTRNS").contains(Objects.toString(detail.get("TASK_CD"), ""))
                && imageMissing(detail, "IMAGE6")) {
            throw new BusinessException("서명을 등록해 주세요.");
        }
        String phone = Objects.toString(detail.get("TEL_NO"), "").trim();
        if (phone.isBlank()) throw new BusinessException("완료 문자를 받을 고객 연락처를 확인해 주세요.");
        Map<String, Object> param = managerParam(user);
        param.put("SERVICE_ID", validateServiceId(serviceId));
        param.put("READY_YN", "C");
        if (numPlateMapper.updateReadyYn(param) != 1) throw new BusinessException("사진등록 완료 상태를 저장하지 못했습니다.", 409);
        if (commonService.sendSms(Map.of(
                    "PAY_HP_NO", phone,
                    "TEXT", Objects.toString(detail.get("CAR_NO"), "") + " 차량의 번호판 교체 작업이 완료되었습니다.",
                    "MSG_TYPE", "3",
                    "SUBJECT", "번호판 교체 완료")) != 1) {
            throw new BusinessException("완료 문자를 발송 대기열에 저장하지 못했습니다.", 409);
        }
    }

    /** 기존 보조판 선택 시 번호판대·총액·환불액과 메모를 함께 변경한다. */
    @Transactional
    public Map<String, Object> updateSubPanel(String serviceId, Map<String, Object> request, UserDto user) {
        Map<String, Object> detail = getProcessDetail(serviceId, user);
        String status = Objects.toString(detail.get("PROC_ST_NM"), "")
                .replace("(임시판)", "").replace("(임시)", "").replace("(전시장)", "");
        if (!Set.of("번호판사진등록요청", "번호판 사진을 다시 등록해 주세요.",
                "신분증사진등록요청", "서명 진행 전 신분증사진등록요청",
                "서명 진행 요청", "번호판사진등록완료").contains(status)) {
            throw new BusinessException("현재 처리상태에서는 보조판 사용 여부를 변경할 수 없습니다.", 409);
        }
        String after = Objects.toString(request.get("used"), "").toUpperCase();
        if (!Set.of("Y", "N").contains(after)) throw new BusinessException("보조판 사용 여부를 선택해 주세요.");

        Map<String, Object> param = managerParam(user);
        param.put("SERVICE_ID", validateServiceId(serviceId));
        numPlateMapper.lockSubPanelService(param);
        Map<String, Object> info = numPlateMapper.getSubPanelInfo(param);
        if (info == null) throw new BusinessException("보조판 결제 정보를 찾을 수 없습니다.", 409);
        String before = Objects.toString(info.get("BOND_YN"), "");
        if (before.isBlank()) throw new BusinessException("기존 보조판 정보를 확인해 주세요.", 409);

        boolean colorBefore = !Set.of("Y", "N").contains(before);
        // 고급형 보조판의 '사용' 선택은 종류 코드를 유지하고 메모만 남기는 기존 동작이다.
        boolean changesValue = !before.equals(after) && !(colorBefore && "Y".equals(after));
        long delta = "N".equals(after) ? -("Y".equals(before) ? 11_000 : 30_000) : 11_000;
        long pay = amount(info.get("TNUM_PAY_AMT"));
        long total = amount(info.get("TOTAL_AMT"));
        long refund = amount(info.get("RT_AMT"));
        boolean hasAcqAccount = !Objects.toString(info.get("ACQ_VBANK_NO"), "").isBlank();
        boolean updateRefund = hasAcqAccount;

        if (changesValue) {
            pay += delta;
            total += delta;
            if (hasAcqAccount) refund += Math.abs(delta);
            else if (serviceId.startsWith("C") && "N".equals(after)) {
                refund = Math.abs(delta);
                updateRefund = true;
            }
            if (pay < 0 || total < 0) throw new BusinessException("보조판 금액 계산 결과를 확인해 주세요.", 409);
        }

        param.putAll(info);
        param.put("PAY_AMT", pay);
        param.put("TOTAL_AMT", total);
        param.put("RT_AMT", refund);
        param.put("BOND_YN", after);
        param.put("UPDATE_RT_AMT", updateRefund && !"A".equals(Objects.toString(info.get("PAY_GB"), "")));

        if (changesValue) {
            if (numPlateMapper.updateSubPanelPayment(param) != 1) throw new BusinessException("번호판대 변경에 실패했습니다.", 409);
            int updated = serviceId.startsWith("R")
                    ? numPlateMapper.updateTrnsSubPanel(param) : numPlateMapper.updateModifySubPanel(param);
            if (updated != 1) throw new BusinessException("보조판 정보 변경에 실패했습니다.", 409);

            boolean refundable = "B".equals(Objects.toString(info.get("PAY_GB"), ""))
                    && (serviceId.startsWith("C") || (hasAcqAccount
                    && (!Objects.toString(info.get("BOND_VBANK_NO"), "").isBlank()
                    || amount(info.get("BOND_AMT")) == 0)));
            if (refundable) numPlateMapper.mergeSubPanelRefund(param);
        }

        String beforeName = "Y".equals(before) ? "일반" : ("N".equals(before) ? "미사용" : "고급형");
        param.put("MEMO_TX", "\n[매니저앱] "
                + LocalDateTime.now().format(DateTimeFormatter.ofPattern("MM-dd HH:mm")) + " "
                + beforeName + " 보조판 사용여부 [" + ("Y".equals(after) ? "사용" : "미사용") + "]으로 선택");
        if (serviceId.startsWith("C")) numPlateMapper.appendModifySubPanelMemo(param);
        else numPlateMapper.appendSubPanelMemo(param);
        return getProcessDetail(serviceId, user);
    }

    private String imageField(int slot) {
        if (slot < 1 || slot > 6) throw new BusinessException("지원하지 않는 사진 구분입니다.");
        return "IMAGE" + slot;
    }

    private long amount(Object value) {
        return value instanceof Number number ? number.longValue()
                : Long.parseLong(Objects.toString(value, "0"));
    }

    private String randomToken(int length) {
        StringBuilder token = new StringBuilder(length);
        for (int i = 0; i < length; i++) token.append(TOKEN_CHARS[SECURE_RANDOM.nextInt(TOKEN_CHARS.length)]);
        return token.toString();
    }

    private Map<String, Object> managerParam(UserDto user) {
        if (!"NUMPLATE_APP".equals(user.getLOGIN_GB())) {
            throw new BusinessException("번호판 앱 로그인이 필요합니다.", 401);
        }
        // 화면에서 받은 휴대폰 번호가 아니라 인증된 세션 값을 모든 모바일 조회 조건에 사용한다.
        String phone = Objects.toString(user.getMPHONE_NO(), "").replaceAll("[^0-9]", "");
        if (phone.length() < 8) throw new BusinessException("로그인 계정의 휴대폰 번호를 확인해 주세요.");
        Map<String, Object> param = new HashMap<>();
        param.put("TEL_NO", phone);
        return param;
    }

    private String validateServiceId(String serviceId) {
        if (serviceId == null || !serviceId.matches("[A-Za-z0-9-]{1,40}")) {
            throw new BusinessException("잘못된 접수번호입니다.");
        }
        return serviceId;
    }

    private String savedInstallTime(Map<String, Object> detail) {
        String hour = Objects.toString(detail.get("INSTALL_TIME"), "");
        String minutes = Objects.toString(detail.get("INSTALL_MINUTES"), "");
        return hour.isBlank() || minutes.isBlank() ? "" : hour + ":" + minutes;
    }

    private void validateVisitSchedule(Map<String, Object> detail, String date, String time) {
        validateSchedule(date, time);
        LocalDate selected = LocalDate.parse(date);
        boolean unchanged = date.equals(Objects.toString(detail.get("INSTALL_DT"), ""))
                && time.equals(savedInstallTime(detail));
        if (!unchanged && selected.isBefore(LocalDate.now())) {
            throw new BusinessException("새 방문 예정일은 오늘 이후로 선택해 주세요.");
        }
        String insuranceStart = Objects.toString(detail.get("INSU_START_DT"), "");
        if (!insuranceStart.isBlank()) {
            LocalDate insuranceDate;
            try {
                insuranceDate = LocalDate.parse(insuranceStart);
            } catch (DateTimeParseException exception) {
                throw new BusinessException("보험 시작일자를 확인해 주세요.", 409);
            }
            if (selected.isBefore(insuranceDate)) {
                throw new BusinessException("보험 시작일자부터 방문 가능합니다.");
            }
        }
    }

    private void validateSchedule(String date, String time) {
        try {
            LocalDate.parse(date);
        } catch (DateTimeParseException exception) {
            throw new BusinessException("방문 예정일을 확인해 주세요.");
        }
        if (!time.matches("(?:09|10|11|13|14|15|16|17):[0-5]0")) {
            throw new BusinessException("방문 예정시간을 확인해 주세요.");
        }
    }

    static String toInstallTime(String time) {
        return time != null && time.matches("\\d{2}:\\d{2}")
                ? time.substring(0, 2) + time.charAt(3)
                : "";
    }

    static String normalizeProcessType(Object value) {
        String processType = Objects.toString(value, "ALL");
        return Set.of("ALL", "INSTALL", "DELIVERY").contains(processType) ? processType : "ALL";
    }

}
