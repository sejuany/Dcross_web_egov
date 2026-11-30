package com.dacos.attach;

import java.util.Arrays;
import java.util.Set;
import java.util.stream.Collectors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;
import com.dacos.attach.mapper.AttachImageMapper;
import com.dacos.auth.dto.UserDto;
import com.dacos.common.BusinessException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;

@Component
public class AttachImageNetworkPolicy implements HandlerInterceptor {
    private static final Logger logger = LoggerFactory.getLogger(AttachImageNetworkPolicy.class);
    private final AttachImageMapper mapper;
    @Value("${attach.images.trusted-proxies:${ATTACH_IMAGE_TRUSTED_PROXIES:127.0.0.1,::1}}")
    private String trustedProxies = "127.0.0.1,::1";

    public AttachImageNetworkPolicy(AttachImageMapper mapper) {
        this.mapper = mapper;
    }

    public void requireAllowed(HttpServletRequest request, UserDto user) {
        String companyId = user == null ? null : user.getCOMPANY_ID();
        try {
            AttachImageAccess.requireAccess(user);
        } catch (BusinessException exception) {
            logger.warn("[AttachImageIP] DENY reason=ACCOUNT_ACCESS companyId={} status={}",
                    logValue(companyId), exception.getStatusCode());
            throw exception;
        }
        if (companyId == null || companyId.isBlank()) {
            logger.warn("[AttachImageIP] DENY reason=MISSING_COMPANY");
            throw new BusinessException("허용되지 않은 IP에서는 탈부착 이미지 관리를 이용할 수 없습니다.", 403);
        }
        String client = clientIp(request, companyId);
        if ("DC001".equals(companyId)) {
            boolean matched = ipv4(client) && ("14.6.167.61".equals(client) || client.startsWith("220.65.183.")
                    || client.startsWith("27.0.238.") || client.startsWith("211.231.103."));
            logger.info("[AttachImageIP] BITS compare companyId={} clientIp={} rules=14.6.167.61|220.65.183.*|27.0.238.*|211.231.103.* matched={} (NUMIP not used)",
                    logValue(companyId), logValue(client), matched);
            if (matched) return;
        } else {
            logger.info("[AttachImageIP] NUMIP lookup GROUP_ID=NUMIP CODE_ID={}", logValue(companyId));
            var details = mapper.getAllowedIpDetails(companyId);
            logger.info("[AttachImageIP] NUMIP result companyId={} rowCount={}", logValue(companyId), details.size());
            for (String detail : details) {
                logger.info("[AttachImageIP] NUMIP row companyId={} DETAIL_NM=[{}]", logValue(companyId), logValue(detail));
                if (detail == null) continue;
                for (String allowed : detail.split("\\|")) {
                    if (allowed.isBlank()) continue;
                    String normalized = normalizeIp(allowed.trim());
                    boolean matched = normalized.equals(client);
                    logger.info("[AttachImageIP] NUMIP compare companyId={} clientIp={} allowedIp=[{}] matched={}",
                            logValue(companyId), logValue(client), logValue(normalized), matched);
                    if (matched) return;
                }
            }
        }
        logger.warn("[AttachImageIP] DENY reason=IP_NOT_ALLOWED companyId={} clientIp={} source={}",
                logValue(companyId), logValue(client), "DC001".equals(companyId) ? "BITS" : "NUMIP");
        throw new BusinessException("허용되지 않은 IP에서는 탈부착 이미지 관리를 이용할 수 없습니다.", 403);
    }

    private String clientIp(HttpServletRequest request, String companyId) {
        HttpServletRequest original = request;
        while (original instanceof HttpServletRequestWrapper wrapper
                && wrapper.getRequest() instanceof HttpServletRequest parent) original = parent;
        String peer = normalizeIp(original.getRemoteAddr());
        String client = peer;
        if (entries(trustedProxies).contains(peer)) {
            String forwarded = original.getHeader("X-Forwarded-For");
            if (forwarded != null && !forwarded.isBlank()) {
                String[] chain = forwarded.split(",");
                for (int i = chain.length - 1; i >= 0 && entries(trustedProxies).contains(client); i--) {
                    client = normalizeIp(chain[i].trim());
                }
            }
            else {
                String real = original.getHeader("X-Real-IP");
                if (real != null && !real.isBlank()) client = normalizeIp(real.trim());
            }
        }
        logger.info("[AttachImageIP] resolve companyId={} method={} path={} peerIp={} trustedProxy={} forwardedFor=[{}] realIp=[{}] clientIp={} trustedProxies=[{}]",
                logValue(companyId), logValue(request.getMethod()), logValue(request.getRequestURI()), logValue(peer),
                entries(trustedProxies).contains(peer), logValue(original.getHeader("X-Forwarded-For")),
                logValue(original.getHeader("X-Real-IP")), logValue(client), logValue(trustedProxies));
        return client;
    }

    private static String logValue(String value) {
        if (value == null) return "-";
        // 전달 헤더 등 외부 입력으로 로그 줄을 위조하거나 과도한 내용을 출력하지 못하게 한다.
        String safe = value.replaceAll("[\\p{Cntrl}]", "_");
        return safe.length() > 300 ? safe.substring(0, 300) + "..." : safe;
    }

    private static Set<String> entries(String value) {
        return Arrays.stream(value == null ? new String[0] : value.split(","))
                .map(String::trim).filter(s -> !s.isEmpty()).collect(Collectors.toSet());
    }

    private static String normalizeIp(String value) {
        if ("0:0:0:0:0:0:0:1".equals(value)) return "::1";
        return value != null && value.startsWith("::ffff:") ? value.substring(7) : value;
    }

    private static boolean ipv4(String value) {
        if (value == null || !value.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}")) return false;
        return Arrays.stream(value.split("\\.")).allMatch(part -> Integer.parseInt(part) <= 255);
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if ("OPTIONS".equalsIgnoreCase(request.getMethod())) return true;
        var session = request.getSession(false);
        UserDto user = session != null && session.getAttribute("user") instanceof UserDto authenticated ? authenticated : null;
        String path = request.getRequestURI().substring(request.getContextPath().length());
        // 로그인 전에는 정적 앱 화면만 열고, 업무 API는 회사별 IP 확인 없이 허용하지 않는다.
        if (user == null && ("/numplateapp/images".equals(path) || "/numplate/attach-image-list".equals(path))) return true;
        requireAllowed(request, user);
        return true;
    }
}
