package com.dacos.attach;

import java.util.Map;
import java.util.Objects;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import com.dacos.auth.AuthService;
import com.dacos.auth.dto.UserDto;
import com.dacos.common.ApiResponse;
import com.dacos.common.BusinessException;
import com.dacos.numplateApp.NumPlateService;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

@RestController
@RequestMapping(AttachImageSessionService.API_PATH)
public class AttachImageController {
    private static final Logger logger = LoggerFactory.getLogger(AttachImageController.class);
    private final AttachImageService service;
    private final AuthService authService;
    private final AttachImageNetworkPolicy networkPolicy;
    private final AttachImageSessionService sessions;

    public AttachImageController(AttachImageService service, AuthService authService,
            AttachImageNetworkPolicy networkPolicy, AttachImageSessionService sessions) {
        this.service = service;
        this.authService = authService;
        this.networkPolicy = networkPolicy;
        this.sessions = sessions;
    }

    @PostMapping("/login")
    public ResponseEntity<Map<String, Object>> login(@RequestBody Map<String, Object> body,
            HttpServletRequest request, HttpServletResponse response) {
        Object rememberMe = body.get("rememberMe");
        if (rememberMe != null && !(rememberMe instanceof Boolean)) {
            throw new BusinessException("로그인 상태 유지 설정을 확인해 주세요.");
        }
        UserDto user = authService.authenticateNumPlateImageAccount(
                Objects.toString(body.get("userId"), ""), Objects.toString(body.get("password"), ""), request.getRemoteAddr());
        networkPolicy.requireAllowed(request, user);
        return sessionResponse(sessions.establish(user, Boolean.TRUE.equals(rememberMe), request, response));
    }

    @GetMapping("/session")
    public ResponseEntity<Map<String, Object>> session(
            @RequestAttribute(AttachImageSessionService.SESSION_ATTRIBUTE) AttachImageSessionService.Session session) {
        return sessionResponse(session);
    }

    @GetMapping("/csrf-token")
    public ResponseEntity<Map<String, String>> csrfToken(
            @RequestAttribute(AttachImageSessionService.SESSION_ATTRIBUTE) AttachImageSessionService.Session session) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("token", session.csrfToken()));
    }

    @PostMapping("/logout")
    public ResponseEntity<Map<String, Object>> logout(
            @RequestAttribute(AttachImageSessionService.SESSION_ATTRIBUTE) AttachImageSessionService.Session session,
            HttpServletRequest request, HttpServletResponse response) {
        sessions.revoke(request, response);
        try {
            authService.logout(session.user().getLOGIN_ID(), session.user().getLOGIN_DT());
        } catch (RuntimeException exception) {
            logger.warn("탈부착 이미지 관리 로그아웃 이력을 기록하지 못했습니다. userId={}",
                    session.user().getLOGIN_ID(), exception);
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("success", true));
    }

    @GetMapping
    public ResponseEntity<ApiResponse<Map<String, Object>>> list(
            @RequestParam(defaultValue = "011") String workCd,
            @RequestParam(defaultValue = "") String carNo,
            @RequestParam(required = false) String startDate,
            @RequestParam(required = false) String endDate,
            @RequestParam(defaultValue = "false") boolean missingReturnPlate,
            @RequestParam(defaultValue = "false") boolean missingPhotos,
            @RequestParam(defaultValue = "false") boolean allImages,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "10") int size,
            @RequestAttribute(AttachImageSessionService.SESSION_ATTRIBUTE) AttachImageSessionService.Session session) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(ApiResponse.ok(service.list(
                session.user(), workCd, carNo, startDate, endDate, missingReturnPlate, missingPhotos, allImages, page, size)));
    }

    @GetMapping("/{serviceId}/{slot:[1-6]}")
    public ResponseEntity<byte[]> image(@PathVariable String serviceId, @PathVariable int slot,
            @RequestParam(defaultValue = "false") boolean thumbnail,
            @RequestAttribute(AttachImageSessionService.SESSION_ATTRIBUTE) AttachImageSessionService.Session session) {
        return imageResponse(service.image(session.user(), serviceId, slot), thumbnail);
    }

    @GetMapping("/{serviceId}/samsong")
    public ResponseEntity<byte[]> samsongImage(@PathVariable String serviceId,
            @RequestParam(defaultValue = "false") boolean thumbnail,
            @RequestAttribute(AttachImageSessionService.SESSION_ATTRIBUTE) AttachImageSessionService.Session session) {
        return imageResponse(service.samsongImage(session.user(), serviceId), thumbnail);
    }

    @PostMapping(value = "/{serviceId}/{slot:[1-6]}", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<ApiResponse<Map<String, Object>>> upload(
            @PathVariable String serviceId,
            @PathVariable int slot,
            @RequestParam("file") MultipartFile file,
            @RequestParam(defaultValue = "false") boolean sendDriveReadySms,
            @RequestAttribute(AttachImageSessionService.SESSION_ATTRIBUTE) AttachImageSessionService.Session session) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(ApiResponse.ok(service.upload(
                session.user(), serviceId, slot, file, sendDriveReadySms)));
    }

    private static ResponseEntity<Map<String, Object>> sessionResponse(AttachImageSessionService.Session session) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(Map.of("user", session.user(), "session", session.describe()));
    }

    private static ResponseEntity<byte[]> imageResponse(byte[] image, boolean thumbnail) {
        byte[] content = thumbnail ? AttachImageThumbnail.create(image) : image;
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .contentType(NumPlateService.imageMediaType(content)).body(content);
    }
}
