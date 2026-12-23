package com.dacos.constructequip;

import java.util.List;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.dacos.common.ApiResponse;
import com.dacos.common.util.AuthUtil;
import com.dacos.constructequip.dto.ConstructEquipSearchRequest;

import jakarta.servlet.http.HttpSession;

/** 건설기계 설정/말소 컨트롤러. */
@RestController
@RequestMapping("/api")
public class ConstructEquipController {

    private static final Logger logger = LoggerFactory.getLogger(ConstructEquipController.class);
    private final ConstructEquipService constructEquipService;

    public ConstructEquipController(ConstructEquipService constructEquipService) {
        this.constructEquipService = constructEquipService;
    }

    @PostMapping("/constructequip/mort/list")
    public ResponseEntity<Map<String, Object>> getCeMortRegList(
            @RequestBody ConstructEquipSearchRequest request) {
        return ResponseEntity.ok(ApiResponse.withKey(
                "list", constructEquipService.getCeMortRegList(request)));
    }

    @GetMapping("/constructequip/mort/detail/{serviceId}")
    public ResponseEntity<Map<String, Object>> getCeMortRegDetail(
            @PathVariable("serviceId") String serviceId) {
        return ResponseEntity.ok(ApiResponse.withKey(
                "data", constructEquipService.getCeMortRegDetail(serviceId)));
    }

    @PostMapping("/constructequip/ers/list")
    public ResponseEntity<Map<String, Object>> getCeMortErsList(
            @RequestBody ConstructEquipSearchRequest request,
            HttpSession session) {
        logger.info("[ConstructEquipController] 건설기계말소 목록 조회 요청");
        return ResponseEntity.ok(ApiResponse.withKey(
                "list", constructEquipService.getCeMortErsList(
                        request, AuthUtil.getLoginUser(session))));
    }

    @PostMapping("/constructequip/ers/list/ledger")
    public ResponseEntity<Map<String, Object>> getCeMortErsLedger(
            @RequestBody Map<String, Object> request,
            HttpSession session) {
        return ResponseEntity.ok(ApiResponse.withKey("data",
                constructEquipService.getCeMortErsLedger(
                        request, AuthUtil.getLoginUser(session))));
    }

    @PostMapping("/constructequip/ers/list/request")
    public ResponseEntity<Map<String, Object>> requestCeMortErsInfo(
            @RequestBody Map<String, Object> request,
            HttpSession session) {
        return ResponseEntity.ok(ApiResponse.withKey("data",
                constructEquipService.requestCeMortErsInfo(
                        request, AuthUtil.getLoginUser(session))));
    }

    @PostMapping("/constructequip/ers/list/reimpose")
    public ResponseEntity<Map<String, Object>> reimposeCeMortErs(
            @RequestBody Map<String, Object> request,
            HttpSession session) {
        return ResponseEntity.ok(ApiResponse.withKey("data",
                constructEquipService.reimposeCeMortErs(
                        request, AuthUtil.getLoginUser(session))));
    }

    @GetMapping("/constructequip/ers/detail/{serviceId}")
    public ResponseEntity<Map<String, Object>> getCeMortErsDetail(
            @PathVariable("serviceId") String serviceId,
            HttpSession session) {
        return ResponseEntity.ok(ApiResponse.withKey("data",
                constructEquipService.getCeMortErsDetail(
                        serviceId, AuthUtil.getLoginUser(session))));
    }

    @GetMapping("/constructequip/ers/request/init")
    public ResponseEntity<Map<String, Object>> initCeMortErsRequest(HttpSession session) {
        return ResponseEntity.ok(ApiResponse.withKey("data",
                constructEquipService.initCeMortErsRequest(AuthUtil.getLoginUser(session))));
    }

    @PostMapping("/constructequip/ers/request/car-info")
    public ResponseEntity<Map<String, Object>> getCeMortErsCarInfo(
            @RequestBody Map<String, Object> request,
            HttpSession session) {
        return ResponseEntity.ok(ApiResponse.withKey("data",
                constructEquipService.getCeLinkedCarInfo(
                        request, AuthUtil.getLoginUser(session))));
    }

    @PostMapping("/constructequip/ers/request/duplicate")
    public ResponseEntity<Map<String, Object>> getCeMortErsDuplicate(
            @RequestBody Map<String, Object> request,
            HttpSession session) {
        return ResponseEntity.ok(ApiResponse.withKey("list",
                constructEquipService.getCeMortErsDuplicates(
                        request, AuthUtil.getLoginUser(session))));
    }

    @PostMapping("/constructequip/ers/request/process")
    public ResponseEntity<Map<String, Object>> processCeMortErs(
            @RequestBody Map<String, Object> request,
            HttpSession session) {
        return ResponseEntity.ok(ApiResponse.withKey("data",
                constructEquipService.processCeMortErs(
                        request, AuthUtil.getLoginUser(session))));
    }

    @PostMapping("/constructequip/ers/request/delete")
    public ResponseEntity<Map<String, Object>> deleteCeMortErs(
            @RequestBody Map<String, Object> request,
            HttpSession session) {
        constructEquipService.deleteCeMortErs(request, AuthUtil.getLoginUser(session));
        return ResponseEntity.ok(ApiResponse.withKey("deleted", true));
    }

    @PostMapping("/constructequip/ers/request/sms")
    public ResponseEntity<Map<String, Object>> sendCeMortErsSms(
            @RequestBody Map<String, Object> request,
            HttpSession session) {
        return ResponseEntity.ok(ApiResponse.withKey("result",
                constructEquipService.sendCeMortErsSms(
                        request, AuthUtil.getLoginUser(session))));
    }

    @PostMapping("/constructequip/ers/request/update-info")
    public ResponseEntity<Map<String, Object>> updateCeMortErsInfo(
            @RequestBody Map<String, Object> request,
            HttpSession session) {
        constructEquipService.updateCeMortErsInfo(
                request, AuthUtil.getLoginUser(session));
        return ResponseEntity.ok(ApiResponse.withKey("updated", true));
    }

    @PostMapping("/constructequip/ers/group/list")
    public ResponseEntity<Map<String, Object>> getCeMortErsGroupList(
            @RequestBody ConstructEquipSearchRequest request) {
        List<Map<String, Object>> list = constructEquipService.getCeMortErsGroupList(request);
        return ResponseEntity.ok(ApiResponse.withKey("list", list));
    }
}
