package com.dacos.config;

import java.io.IOException;
import java.nio.charset.StandardCharsets;

import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

import com.dacos.attach.AttachImageAccess;
import com.dacos.auth.AuthController;
import com.dacos.auth.dto.UserDto;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;

/** 배포 전에 발급된 공용 세션의 이미지 관리 계정이 다른 서비스의 권한을 얻지 못하게 한다. */
@Component
public class NumPlateImageSessionInterceptor implements HandlerInterceptor {
    private final LoginSessionPolicy sessionPolicy;

    public NumPlateImageSessionInterceptor(LoginSessionPolicy sessionPolicy) {
        this.sessionPolicy = sessionPolicy;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) throws IOException {
        HttpSession session = request.getSession(false);
        if ("OPTIONS".equalsIgnoreCase(request.getMethod()) || session == null
                || !(session.getAttribute(AuthController.SESSION_USER) instanceof UserDto user)
                || !AttachImageAccess.isAppUser(user)) return true;
        String path = request.getRequestURI().substring(request.getContextPath().length());
        // 기존 이미지 사용자가 ERP 또는 매니저의 새 자격 증명으로 로그인할 수 있다.
        boolean post = "POST".equals(request.getMethod());
        if (post && (path.equals("/api/login") || path.equals("/api/numplateapp/login")
                || path.equals("/api/numplateapp/password/reset")
                || path.equals("/api/numplateapp/passkeys/login/options")
                || path.equals("/api/numplateapp/passkeys/login/verify"))) return true;
        if (sessionPolicy.isExpired(session)) {
            sessionPolicy.invalidate(request, response, session);
            return reject(response, 401);
        }
        boolean read = "GET".equals(request.getMethod()) && (
                path.equals("/api/numplateapp/session") || path.equals("/api/csrf-token"));
        if (read || (post && path.equals("/api/logout"))) return true;
        return reject(response, 403);
    }

    private boolean reject(HttpServletResponse response, int status) throws IOException {
        response.setStatus(status);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.setContentType("application/json");
        response.setHeader("Cache-Control", "no-store");
        response.getWriter().write("{\"success\":false,\"message\":\"이미지 관리 전용 계정입니다.\"}");
        return false;
    }
}
