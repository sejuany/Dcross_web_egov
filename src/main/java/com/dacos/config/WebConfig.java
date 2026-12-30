package com.dacos.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.ComponentScan;
import org.springframework.context.annotation.Configuration;
import org.springframework.lang.NonNull;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import com.dacos.attach.AttachImageSessionService;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.MapperFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.json.JsonMapper;

@Configuration
@ComponentScan(basePackages = "com.dacos")
public class WebConfig implements WebMvcConfigurer {

    private final SessionAuthInterceptor sessionAuthInterceptor;
    private final CsrfProtectionInterceptor csrfProtectionInterceptor;
    private final NumPlateImageSessionInterceptor imageSessionInterceptor;
    private final com.dacos.attach.AttachImageAccessInterceptor imageAccessInterceptor;

    public WebConfig(
            SessionAuthInterceptor sessionAuthInterceptor,
            CsrfProtectionInterceptor csrfProtectionInterceptor,
            NumPlateImageSessionInterceptor imageSessionInterceptor,
            com.dacos.attach.AttachImageAccessInterceptor imageAccessInterceptor) {
        this.sessionAuthInterceptor = sessionAuthInterceptor;
        this.csrfProtectionInterceptor = csrfProtectionInterceptor;
        this.imageSessionInterceptor = imageSessionInterceptor;
        this.imageAccessInterceptor = imageAccessInterceptor;
    }

    /**
     * Jackson 대소문자 무시 설정
     * 프론트에서 START_DT, END_DT 등 대문자로 전송 시 DTO 필드와 정상 매핑
     */
    @Bean
    public ObjectMapper objectMapper() {
        return JsonMapper.builder()
                .enable(MapperFeature.ACCEPT_CASE_INSENSITIVE_PROPERTIES)
                .disable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
                .findAndAddModules()
                .build();
    }
    @Override
    public void addInterceptors(@NonNull InterceptorRegistry registry) {
        String imageApi = AttachImageSessionService.API_PATH;
        registry.addInterceptor(imageAccessInterceptor).addPathPatterns(imageApi, imageApi + "/**");
        registry.addInterceptor(imageSessionInterceptor).addPathPatterns("/api/**").excludePathPatterns(imageApi, imageApi + "/**");
        registry.addInterceptor(sessionAuthInterceptor)
                .addPathPatterns("/api/**")
                .excludePathPatterns(
                        imageApi,
                        imageApi + "/**",
                        "/api/login",
                        "/api/numplateapp/login",
                        "/api/numplateapp/password/reset",
                        "/api/numplateapp/passkeys/login/options",
                        "/api/numplateapp/passkeys/login/verify",
                        "/api/numplateapp/id-card",
                        "/api/logout",
                        "/api/auth/withauth/token",
                        "/api/auth/withauth/verify",
                        "/api/auth/mobile/request",
                        "/api/auth/mobile/verify",
                        "/api/company/search",
                        "/api/company/association-list",
                        "/api/company/branch-list",
                        "/api/company/signup/sangsa-list",
                        "/api/member/check-id",
                        "/api/member/signup",
                        "/api/customer/**",
                        "/api/attach/form",
                        "/api/status",
                        "/api/log/login-enter",
                        "/api/telegram/send",
                        // 이 두 서버 간 API는 Controller에서 X-Push-Api-Key를 검증한다.
                        "/api/internal/numplate/push/message",
                        "/api/internal/numplate/push/assignment",
                        // Existing server-to-server caller must be migrated to internal authentication.
                        "/api/internal/registration-mail/**");

        // 로그인 확인 다음에 세션 기반 변경 요청의 CSRF 토큰을 검증한다.
        registry.addInterceptor(csrfProtectionInterceptor)
                .addPathPatterns("/api/**");
    }

	@Override
	public void addCorsMappings(@NonNull CorsRegistry registry) {
	    registry.addMapping("/**")
	            .allowedOrigins("http://localhost:3000", "http://localhost:8080", "https://web.dcross.kr", "http://w.dcross.kr")
	            .allowedMethods("*")
	            .allowedHeaders("*")
	            .exposedHeaders("X-CSRF-REQUIRED")
	            .allowCredentials(true);
	}

	@Override
	public void addResourceHandlers(@NonNull ResourceHandlerRegistry registry) {
		// static 폴더의 정적 리소스(js, css, img 등)를 서빙하기 위한 설정
		// React 빌드 결과물이 static/static 하위에 위치하므로 이를 명시적으로 매핑
		registry.addResourceHandler("/static/**")
				.addResourceLocations("classpath:/static/static/");
		
		registry.addResourceHandler("/**")
				.addResourceLocations("classpath:/static/");
	}
}
