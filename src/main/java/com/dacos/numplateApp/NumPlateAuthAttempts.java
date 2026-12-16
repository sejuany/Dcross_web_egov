package com.dacos.numplateApp;

import java.time.Duration;
import java.util.HashMap;
import java.util.Map;

import org.springframework.stereotype.Component;

import com.dacos.common.BusinessException;

/** 해시 계산 전에 계정과 접속 주소의 인증 시도 수를 확인한다. */
@Component
class NumPlateAuthAttempts {

    private static final int MAX_BUCKETS = 10_000;
    private final Map<String, Window> attempts = new HashMap<>();
    private long nextCleanup;

    void login(String address, String phone) {
        check("login:ip:" + address, Duration.ofMinutes(1), 120);
        check("login:account:" + phone, Duration.ofMinutes(5), 10);
    }

    void reset(String address) {
        check("reset:ip:" + address, Duration.ofMinutes(1), 30);
    }

    private synchronized void check(String key, Duration duration, int limit) {
        long now = System.currentTimeMillis();
        if (now >= nextCleanup) {
            attempts.values().removeIf(window -> window.expiresAt <= now);
            nextCleanup = now + Duration.ofMinutes(1).toMillis();
        }
        Window window = attempts.get(key);
        if (window == null || window.expiresAt <= now) {
            if (window == null && attempts.size() >= MAX_BUCKETS) {
                throw tooManyAttempts();
            }
            window = new Window(now + duration.toMillis());
            attempts.put(key, window);
        }
        if (window.count >= limit) throw tooManyAttempts();
        window.count++;
    }

    private BusinessException tooManyAttempts() {
        return new BusinessException("인증 시도가 많습니다. 잠시 후 다시 시도해 주세요.", 429);
    }

    private static final class Window {
        private final long expiresAt;
        private int count;

        private Window(long expiresAt) {
            this.expiresAt = expiresAt;
        }
    }
}
