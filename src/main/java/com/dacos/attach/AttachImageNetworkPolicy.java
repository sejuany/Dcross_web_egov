package com.dacos.attach;

import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.event.Level;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import com.dacos.attach.mapper.AttachImageMapper;
import com.dacos.auth.dto.UserDto;
import com.dacos.common.BusinessException;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;

@Component
public class AttachImageNetworkPolicy {
    private static final Logger logger = LoggerFactory.getLogger(AttachImageNetworkPolicy.class);
    private final AttachImageMapper mapper;
    private final Set<String> trustedProxies;

    public AttachImageNetworkPolicy(AttachImageMapper mapper,
            @Value("${attach.images.trusted-proxies:${ATTACH_IMAGE_TRUSTED_PROXIES:127.0.0.1,::1}}") String trustedProxies) {
        this.mapper = mapper;
        this.trustedProxies = Arrays.stream(trustedProxies.split(","))
                .map(AttachImageNetworkPolicy::normalizeIp).filter(ip -> !ip.isEmpty()).collect(Collectors.toUnmodifiableSet());
    }

    public void requireAllowed(HttpServletRequest request, UserDto user) {
        AttachImageAccess.requireAccess(user);
        String companyId = user.getCOMPANY_ID() == null ? "" : user.getCOMPANY_ID().trim();
        // NUMIP에서 같은 허용 IP 목록을 쓰는 회사는 공통 코드로 조회한다.
        String codeId = switch (companyId) {
            case "CB053", "CB307", "CB057" -> "ETC";
            case "DC001" -> "BITS";
            default -> companyId;
        };
        boolean bits = "DC001".equals(companyId);
        List<String> rules = codeId.isEmpty() ? List.of() : mapper.getAllowedIpDetails(codeId);
        // 기존 환경에서는 비츠의 허용 IP가 DC001 코드에 등록되어 있다. BITS 행이 없을 때만 조회한다.
        if (bits && rules.isEmpty()) {
            codeId = "DC001";
            rules = mapper.getAllowedIpDetails(codeId);
        }
        // 전달 헤더가 반영되기 전의 원본 요청에서 서버에 직접 연결한 IP를 확인한다.
        HttpServletRequest original = request;
        while (original instanceof HttpServletRequestWrapper wrapper
                && wrapper.getRequest() instanceof HttpServletRequest parent) original = parent;
        String peer = normalizeIp(original.getRemoteAddr());
        String client = clientIp(original, peer);
        // DETAIL_NM에 파이프(|)로 구분해 등록한 각 IP 규칙을 확인한다.
        boolean allowed = !client.isEmpty() && rules.stream().filter(rule -> rule != null)
                .flatMap(rule -> Arrays.stream(rule.split("\\|")))
                .anyMatch(rule -> matchesRule(client, rule.trim(), bits));
        String path = request.getRequestURI().substring(request.getContextPath().length());
        boolean login = (AttachImageSessionService.API_PATH + "/login").equals(path);
        if (login) {
            logger.atLevel(allowed ? Level.INFO : Level.WARN).log(
                    "[AttachImageIP] {} clientIp={}", allowed ? "ALLOWED" : "DENIED",
                    client.isEmpty() ? "unavailable" : client);
        }
        if (!allowed) {
            if (!login) {
                logger.warn("[AttachImageIP] DENIED companyId={} codeId={}", companyId, codeId);
            }
            throw new BusinessException("허용되지 않은 IP에서는 탈부착 이미지 관리를 이용할 수 없습니다.", 403);
        }
        // 사진마다 허용 로그가 반복되지 않도록 로그인 외에는 목록 조회 성공만 기록한다.
        if (AttachImageSessionService.API_PATH.equals(path)) {
            logger.info("[AttachImageIP] ALLOWED companyId={} codeId={}", companyId, codeId);
        }
    }

    private String clientIp(HttpServletRequest request, String peer) {
        // 등록된 프록시를 통해 들어온 요청에서만 전달 헤더를 신뢰한다.
        if (!trustedProxies.contains(peer)) return peer;
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded == null || forwarded.isBlank()) {
            String client = normalizeIp(request.getHeader("X-Real-IP"));
            return trustedProxies.contains(client) ? "" : client;
        }
        String client = peer;
        String[] chain = forwarded.split(",", -1);
        // 서버에 가까운 오른쪽부터 신뢰 프록시를 건너뛰어 처음 만나는 외부 IP를 사용한다.
        for (int i = chain.length - 1; i >= 0 && trustedProxies.contains(client); i--) {
            client = normalizeIp(chain[i]);
        }
        // 전달 정보에 신뢰 프록시만 있으면 고객 IP로 사용할 주소가 없다.
        return trustedProxies.contains(client) ? "" : client;
    }

    private static boolean matchesRule(String client, String rule, boolean bits) {
        // 비츠는 전체 IP 외에 220.65.183. 또는 220.65.183.* 형태의 IPv4 대역도 허용한다.
        if (bits && rule.matches("[0-9]{1,3}(\\.[0-9]{1,3}){2}\\.\\*?")) {
            String prefix = rule.endsWith("*") ? rule.substring(0, rule.length() - 1) : rule;
            return !normalizeIp(prefix + "0").isEmpty() && client.startsWith(prefix);
        }
        return client.equals(normalizeIp(rule));
    }

    private static String normalizeIp(String input) {
        if (input == null) return "";
        String value = input.trim().toLowerCase(Locale.ROOT);
        // IP 주소 형식만 파싱해 IPv6 표기 차이를 줄이고 호스트 이름 조회를 피한다.
        boolean ipv4 = value.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}");
        boolean ipv6 = value.contains(":") && value.matches("[0-9a-f:.]{2,45}");
        if (!ipv4 && !ipv6) return "";
        if (ipv4 && Arrays.stream(value.split("\\.")).anyMatch(octet -> Integer.parseInt(octet) > 255)) return "";
        try {
            return InetAddress.getByName(value).getHostAddress();
        } catch (UnknownHostException invalidIp) {
            return "";
        }
    }
}
