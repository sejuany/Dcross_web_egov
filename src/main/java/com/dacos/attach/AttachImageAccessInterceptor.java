package com.dacos.attach;

import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

@Component
public class AttachImageAccessInterceptor implements HandlerInterceptor {
    private final AttachImageNetworkPolicy networkPolicy;
    private final AttachImageSessionService sessions;

    public AttachImageAccessInterceptor(AttachImageNetworkPolicy networkPolicy, AttachImageSessionService sessions) {
        this.networkPolicy = networkPolicy;
        this.sessions = sessions;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if ("OPTIONS".equalsIgnoreCase(request.getMethod())) return true;
        String path = request.getRequestURI().substring(request.getContextPath().length());
        response.setHeader("Cache-Control", "no-store");
        if ("POST".equals(request.getMethod()) && (AttachImageSessionService.API_PATH + "/login").equals(path)) {
            return true;
        }
        var session = sessions.require(request);
        boolean canLogoutFromAnyIp = ("GET".equals(request.getMethod())
                && (AttachImageSessionService.API_PATH + "/csrf-token").equals(path))
                || ("POST".equals(request.getMethod()) && (AttachImageSessionService.API_PATH + "/logout").equals(path));
        if (!canLogoutFromAnyIp) networkPolicy.requireAllowed(request, session.user());
        request.setAttribute(AttachImageSessionService.SESSION_ATTRIBUTE, session);
        return true;
    }
}
