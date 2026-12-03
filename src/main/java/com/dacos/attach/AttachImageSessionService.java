package com.dacos.attach;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Component;

import com.dacos.auth.dto.UserDto;
import com.dacos.common.BusinessException;
import com.dacos.config.CsrfTokenService;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

@Component
public class AttachImageSessionService {
    public static final String API_PATH = "/api/attach/images";
    public static final String COOKIE_NAME = "ATTACH_IMAGE_SESSION";
    public static final String SESSION_ATTRIBUTE = "com.dacos.attach.imageSession";
    private static final Duration IDLE_TIMEOUT = Duration.ofMinutes(30);
    private static final Duration REMEMBER_TIMEOUT = Duration.ofDays(30);

    // shortcut: 세션은 단일 서버 메모리에 저장한다. 여러 인스턴스로 운영할 때 공유 저장소로 옮긴다.
    private final ConcurrentMap<String, Session> sessions = new ConcurrentHashMap<>();
    private final CsrfTokenService tokens;
    private final Clock clock;

    @Autowired
    public AttachImageSessionService(CsrfTokenService tokens) {
        this(tokens, Clock.systemUTC());
    }

    AttachImageSessionService(CsrfTokenService tokens, Clock clock) {
        this.tokens = tokens;
        this.clock = clock;
    }

    Session establish(UserDto user, boolean rememberMe, HttpServletRequest request, HttpServletResponse response) {
        Instant now = clock.instant();
        sessions.entrySet().removeIf(entry -> entry.getValue().isExpired(now));
        String previous = cookieId(request);
        if (previous != null) sessions.remove(previous);

        String id = tokens.generate();
        var session = new Session(user, tokens.generate(), rememberMe,
                now.plus(rememberMe ? REMEMBER_TIMEOUT : IDLE_TIMEOUT));
        sessions.put(id, session);
        writeCookie(request, response, id, rememberMe ? REMEMBER_TIMEOUT : null);
        return session;
    }

    Session require(HttpServletRequest request) {
        String id = cookieId(request);
        Instant now = clock.instant();
        Session session = id == null ? null : sessions.computeIfPresent(id, (key, saved) -> {
            if (saved.isExpired(now)) return null;
            return saved.rememberMe() ? saved : new Session(saved.user(), saved.csrfToken(), false, now.plus(IDLE_TIMEOUT));
        });
        if (session == null) {
            // 이전 탭의 늦은 401 응답이 갱신된 로그인 쿠키를 지우지 않도록 한다.
            throw new BusinessException("탈부착 이미지 관리 로그인이 필요합니다.", 401);
        }
        return session;
    }

    void revoke(HttpServletRequest request, HttpServletResponse response) {
        String id = cookieId(request);
        if (id != null && sessions.remove(id) != null) writeCookie(request, response, "", Duration.ZERO);
    }

    public static boolean isImageApi(HttpServletRequest request) {
        if (request.getAttribute(SESSION_ATTRIBUTE) instanceof Session) return true;
        String path = request.getRequestURI().substring(request.getContextPath().length());
        return API_PATH.equals(path) || path.startsWith(API_PATH + "/");
    }

    public static UserDto requestUser(HttpServletRequest request) {
        return request.getAttribute(SESSION_ATTRIBUTE) instanceof Session session ? session.user() : null;
    }

    public static String requestCsrfToken(HttpServletRequest request) {
        return request.getAttribute(SESSION_ATTRIBUTE) instanceof Session session ? session.csrfToken() : null;
    }

    private static String cookieId(HttpServletRequest request) {
        Cookie[] cookies = request.getCookies();
        if (cookies == null) return null;
        for (Cookie cookie : cookies) {
            if (COOKIE_NAME.equals(cookie.getName())) return cookie.getValue();
        }
        return null;
    }

    private static void writeCookie(HttpServletRequest request, HttpServletResponse response, String id, Duration maxAge) {
        var cookie = ResponseCookie.from(COOKIE_NAME, id)
                .path(request.getContextPath() + API_PATH).httpOnly(true).secure(request.isSecure()).sameSite("Lax");
        if (maxAge != null) cookie.maxAge(maxAge);
        response.addHeader(HttpHeaders.SET_COOKIE, cookie.build().toString());
    }

    record Session(UserDto user, String csrfToken, boolean rememberMe, Instant expiresAt) {
        boolean isExpired(Instant now) {
            return !now.isBefore(expiresAt);
        }

        Map<String, Object> describe() {
            Map<String, Object> result = new HashMap<>();
            result.put("rememberMe", rememberMe);
            result.put("expiresAt", rememberMe ? expiresAt.toString() : null);
            return result;
        }
    }
}
