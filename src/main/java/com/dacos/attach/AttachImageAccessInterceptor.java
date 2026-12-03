package com.dacos.attach;

import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

import com.dacos.auth.dto.UserDto;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

@Component
public class AttachImageAccessInterceptor implements HandlerInterceptor {
    private final AttachImageNetworkPolicy networkPolicy;

    public AttachImageAccessInterceptor(AttachImageNetworkPolicy networkPolicy) {
        this.networkPolicy = networkPolicy;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if ("OPTIONS".equalsIgnoreCase(request.getMethod())) return true;
        var session = request.getSession(false);
        UserDto user = session != null && session.getAttribute("user") instanceof UserDto authenticated ? authenticated : null;
        String path = request.getRequestURI().substring(request.getContextPath().length());
        // 로그인 전에는 정적 앱 화면만 열고, 업무 API는 계정 권한을 확인한다.
        if (user == null && ("/numplateapp/images".equals(path) || "/numplate/attach-image-list".equals(path))) return true;
        networkPolicy.requireAllowed(request, user);
        return true;
    }
}
