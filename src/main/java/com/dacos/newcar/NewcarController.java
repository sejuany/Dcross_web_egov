package com.dacos.newcar;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.io.Resource;
import org.springframework.core.io.UrlResource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import com.dacos.attach.AttachService;
import com.dacos.auth.dto.UserDto;
import com.dacos.common.ApiResponse;
import com.dacos.common.BusinessException;
import com.dacos.common.CommonService;
import com.dacos.common.util.AuthUtil;
import com.dacos.newcar.dto.NewcarSearchRequest;
import com.dacos.newcar.dto.WaPrivacyExcelRequest;

import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;

/**
 * 신차 등록 컨트롤러
 * - 예외 처리는 GlobalExceptionHandler가 담당합니다.
 */
@RestController
@RequestMapping("/api/newcar")
public class NewcarController {

    private static final Logger logger = LoggerFactory.getLogger(NewcarController.class);

    private final NewcarService newcarService;
    private final CommonService commonService;
    private final AttachService attachService;
    private final NumplateSelectionService numplateService;
    private final NewcarPdfExtractService newcarPdfExtractService;

    public NewcarController(NewcarService newcarService, CommonService commonService, NewcarPdfExtractService newcarPdfExtractService, AttachService attachService, NumplateSelectionService numplateService) {
        this.newcarService = newcarService;
        this.commonService = commonService;
        this.newcarPdfExtractService = newcarPdfExtractService;
        this.attachService = attachService;
        this.numplateService = numplateService;
    }
    
    /**
     * 신차 목록 조회
     * POST /api/newcar/list
     */
    @PostMapping("/list")
    public ResponseEntity<Map<String, Object>> getNewCarList(@RequestBody NewcarSearchRequest request, HttpSession session) {
        logger.info("[NewcarController] 신차 목록 조회 요청");
        UserDto user = AuthUtil.getLoginUser(session);
        List<Map<String, Object>> list = newcarService.getNewCarList(request, user);
        // 프론트엔드 호환: { "success": true, "list": [...] }
        return ResponseEntity.ok(ApiResponse.withKey("list", list));
    }

    /**
     * WA 전용 신규신청현황 목록 조회
     * POST /api/newcar/wa-list
     */
    @PostMapping("/wa-list")
    public ResponseEntity<Map<String, Object>> getWaNewCarList(@RequestBody NewcarSearchRequest request, HttpSession session) {
        logger.info("[NewcarController] WA 신규신청현황 조회 요청");
        UserDto user = AuthUtil.getLoginUser(session);
        List<Map<String, Object>> list = newcarService.getWaNewCarList(request, user);
        return ResponseEntity.ok(ApiResponse.withKey("list", list));
    }

    @PostMapping("/dacos-list")
    public ResponseEntity<Map<String, Object>> getDacosNewCarList(
            @RequestBody NewcarSearchRequest request,
            HttpSession session) {
        logger.info("[NewcarController] DACOS 딜러시스템 신규신청현황 조회 요청");
        UserDto user = AuthUtil.getLoginUser(session);
        List<Map<String, Object>> list = newcarService.getDacosNewCarList(request, user);
        return ResponseEntity.ok(ApiResponse.withKey("list", list));
    }

    @GetMapping("/initial-search")
    public ResponseEntity<Map<String, Object>> getInitialSearchTeams(HttpSession session) {
        AuthUtil.getLoginUser(session);
        return ResponseEntity.ok()
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .body(ApiResponse.withKey("teams", newcarService.getInitialSearchTeams()));
    }

    @GetMapping("/dacos-company-options")
    public ResponseEntity<Map<String, Object>> getDacosWaCompanyOptions(HttpSession session) {
        UserDto user = AuthUtil.getLoginUser(session);
        List<Map<String, Object>> list = newcarService.getDacosWaCompanyOptions(user);
        return ResponseEntity.ok(ApiResponse.withKey("list", list));
    }

    @PostMapping("/wa-excel/verify-password")
    public ResponseEntity<Map<String, Object>> verifyWaExcelPassword(
            @RequestBody Map<String, Object> request,
            HttpSession session) {
        UserDto user = AuthUtil.getLoginUser(session);
        String password = String.valueOf(request.getOrDefault("PASS_WD", ""));
        boolean verified = newcarService.verifyWaExcelPassword(user, password);

        return ResponseEntity.ok(Map.of(
                "success", verified,
                "message", verified ? "비밀번호가 확인되었습니다." : "비밀번호가 일치하지 않습니다."
        ));
    }

    @PostMapping("/wa-excel/privacy")
    public ResponseEntity<Map<String, Object>> getWaPrivacyExcelList(
            @RequestBody WaPrivacyExcelRequest request,
            HttpSession session) {
        UserDto user = AuthUtil.getLoginUser(session);

        if (!newcarService.verifyWaExcelPassword(user, request.getPASS_WD())) {
            return ResponseEntity.ok(Map.of(
                    "success", false,
                    "message", "비밀번호가 일치하지 않습니다."
            ));
        }

        NewcarSearchRequest search = request.getSEARCH() == null
                ? new NewcarSearchRequest()
                : request.getSEARCH();
        List<Map<String, Object>> list = newcarService.getWaPrivacyExcelList(search, user);

        return ResponseEntity.ok(ApiResponse.withKey("list", list));
    }

    /**
     * 신차 상세 조회
     * GET /api/newcar/detail/{serviceId}
     */
    @GetMapping("/detail/{serviceId}")
    public ResponseEntity<Map<String, Object>> getNewCarDetail(HttpSession session, 
    		@PathVariable("serviceId") String serviceId) {
        logger.info("[NewcarController] 신차 상세 조회 요청 - serviceId: {}", serviceId);
        
        UserDto user = AuthUtil.getLoginUser(session);
        
        Map<String, Object> detail = newcarService.getNewCarDetail(user, serviceId);
        // 프론트엔드 호환: { "success": true, "data": {...} }
        return ResponseEntity.ok(ApiResponse.withKey("data", detail));
    }

    @PostMapping("/lease-address-change/notify")
    public ApiResponse<Map<String, String>> notifyLeaseAddressChange(
            @RequestBody Map<String, Object> request, HttpSession session) {
        UserDto user = AuthUtil.getLoginUser(session);
        String memo = newcarService.notifyLeaseAddressChange(request, user);
        return ApiResponse.ok(Map.of("MEMO_TX", memo));
    }

    @PostMapping("/wa/registration-delivery-address/{serviceId}")
    public ResponseEntity<Void> updateRegistrationDeliveryAddress(HttpSession session,
            @PathVariable("serviceId") String serviceId,
            @RequestBody Map<String, Object> request) {
        newcarService.updateRegistrationDeliveryAddress(AuthUtil.getLoginUser(session), serviceId, request);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/wa/registration-date/{serviceId}")
    public ResponseEntity<Void> updateWaRegistrationDate(HttpSession session,
            @PathVariable("serviceId") String serviceId,
            @RequestBody Map<String, Object> request) {
        newcarService.updateWaRegistrationDate(AuthUtil.getLoginUser(session), serviceId, request);
        return ResponseEntity.noContent().build();
    }
    
    /**
     * 다건 상태 변경
     * POST /api/newcar/change-proc-st
     */
    @PostMapping("/change-proc-st")
    public ResponseEntity<Map<String, Object>> changeProcSt(
            @RequestBody Map<String, Object> request,
            HttpSession session) {
        logger.info("[NewcarController] 상태 변경 요청");
        UserDto user = AuthUtil.getLoginUser(session);
        List<String> serviceIds = toStringList(request.get("SERVICE_IDS"), "SERVICE_IDS");
        String procSt = String.valueOf(request.getOrDefault("PROC_ST", "")).trim();
        int result = newcarService.changeProcSt(serviceIds, procSt, user);
        return ResponseEntity.ok(ApiResponse.withKey("result", result));
    }
    
    /**
     * 엑셀 업로드
     * POST /api/newcar/excel-upload
     */
    @PostMapping("/excel-upload")
    public ResponseEntity<Map<String, Object>> uploadExcel(@RequestParam("file") MultipartFile file, HttpSession session) {
        try {
            UserDto user = AuthUtil.getLoginUser(session);
            Map<String, Object> result = newcarService.uploadExcel(file, user);
            return ResponseEntity.ok(ApiResponse.withKey("data", result));
        } catch (Exception e) {
            return ResponseEntity.ok(Map.of(
                    "success", false,
                    "message", "처리 중 오류가 발생하였습니다"
            ));
        }
    }

    /** 공급가액 수정 엑셀 매칭 */
    @PostMapping("/supply-amount-upload")
    public ResponseEntity<Map<String, Object>> previewSupplyAmounts(
            @RequestParam("file") MultipartFile file,
            @RequestParam("amountOnly") boolean amountOnly,
            HttpSession session) {
        UserDto user = AuthUtil.getLoginUser(session);
        Map<String, Object> result = newcarService.previewSupplyAmounts(file, user, amountOnly);
        return ResponseEntity.ok(ApiResponse.withKey("data", result));
    }

    /** 공급가액과 계산 결과 일괄 반영 */
    @PostMapping("/supply-amount-apply")
    public ResponseEntity<Map<String, Object>> applySupplyAmountCalculations(
            @RequestBody List<Map<String, Object>> rows,
            @RequestParam("amountOnly") boolean amountOnly,
            HttpSession session) {
        UserDto user = AuthUtil.getLoginUser(session);
        Map<String, Object> result = newcarService.applySupplyAmountCalculations(rows, user, amountOnly);
        return ResponseEntity.ok(ApiResponse.withKey("data", result));
    }

    /** 접수건의 엑셀 데이터 수정 이력 조회 */
    @GetMapping("/data-change-history/{serviceId}")
    public ResponseEntity<Map<String, Object>> getDataChangeHistory(
            @PathVariable("serviceId") String serviceId,
            HttpSession session) {
        UserDto user = AuthUtil.getLoginUser(session);
        return ResponseEntity.ok(ApiResponse.withKey(
                "list", newcarService.getDataChangeHistory(serviceId, user)));
    }
    
    /**
     * 엑셀 업로드 양식 다운로드
     * GET /api/newcar/excel-template
     */
    @GetMapping("/excel-template")
    public void downloadExcelTemplate(
            @RequestParam("fileName") String fileName,
            HttpServletResponse response,
            HttpSession session) {

        try {
            AuthUtil.getLoginUser(session);
            newcarService.downloadExcelTemplate(fileName, response);

        } catch (Exception e) {

            logger.error("엑셀 업로드 양식 다운로드 오류", e);

            response.setStatus(HttpServletResponse.SC_INTERNAL_SERVER_ERROR);

        }
    }

    @GetMapping("/production-certificate-options")
    public ResponseEntity<Map<String, Object>> productionCertificateOptions(HttpSession session) {
        validatePdfUploadCompany(AuthUtil.getLoginUser(session));
        return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore())
                .body(ApiResponse.withKey("data", Map.of("imageUploadEnabled", newcarPdfExtractService.isImageUploadEnabled())));
    }

    @PostMapping("/pdf-extract")
    public ResponseEntity<Map<String, Object>> extractPdf(@RequestParam("file") MultipartFile file, HttpSession session) {
        try {
            UserDto user = AuthUtil.getLoginUser(session);
            validatePdfUploadCompany(user);
            Map<String, Object> result = newcarPdfExtractService.extractProductionCertificate(file);
            return ResponseEntity.ok(ApiResponse.withKey("data", result));
        } catch (BusinessException e) {
            if (e instanceof NewcarOcrService.UnreadableCertificate
                    && "WB001".equals(AuthUtil.getLoginUser(session).getCOMPANY_ID())) {
                return ResponseEntity.ok(Map.of("success", false, "manualEntry", true, "message", e.getMessage()));
            }
            return ResponseEntity.ok(Map.of("success", false, "message", e.getMessage()));
        } catch (Exception e) {
            logger.warn("[NewcarController] PDF 제작증 추출 실패 type={}", e.getClass().getSimpleName());
            return ResponseEntity.ok(Map.of(
                    "success", false,
                    "message","처리 중 오류가 발생하였습니다"
            ));
        }
    }

    @PostMapping("/pdf-upload")
    public ResponseEntity<Map<String, Object>> uploadPdf(
            @RequestParam("files") MultipartFile[] files,
            @RequestParam(value = "registrationType", defaultValue = "PERSONAL") String registrationType,
            HttpSession session) {
        try {
            UserDto user = AuthUtil.getLoginUser(session);
            validatePdfUploadCompany(user);
            List<Map<String, Object>> extractedRows = newcarPdfExtractService.extractAndSaveProductionCertificates(files, user);
            Map<String, Object> result = newcarService.uploadPdf(extractedRows, user, registrationType);
            return ResponseEntity.ok(ApiResponse.withKey("data", result));
        } catch (Exception e) {
            logger.error("[NewcarController] PDF 제작증 업로드 신청 실패", e);
            return ResponseEntity.ok(Map.of(
                    "success", false,
                    "message", "처리 중 오류가 발생하였습니다"
            ));
        }
    }
    
    /**
     * 차량비용 납부
     * POST /api/newcar/payment-process
     */
    @PostMapping("/payment-process")
    public ResponseEntity<Map<String, Object>> paymentProcess(
            @RequestBody List<Map<String, Object>> request,
            HttpSession session) {

        UserDto user = AuthUtil.getLoginUser(session);

        int result = newcarService.paymentProcess(request, user);

        return ResponseEntity.ok(
                ApiResponse.withKey("result", result)
        );
    }
    
    /**
     * 신규등록 기본정보 초기화
     * 접수번호 없는 경우 이쪽으로 들어온다.
     * GET /api/newcar/init
     */
    @GetMapping("/init")
    public ResponseEntity<Map<String, Object>> initNewCar(HttpSession session) {

        UserDto user = AuthUtil.getLoginUser(session);

        logger.info("[NewcarController] 신규등록 기본정보 초기화 - user: {}", user);

        Map<String, Object> result = newcarService.initNewCar(user);
        
        return ResponseEntity.ok(ApiResponse.withKey("data", result));
    }
    
    
    /**
     * 로그인 회사별 Maker와 차명 기준 차량제원 조회
     * GET /api/newcar/car-spec?carName=...
     */
    @GetMapping("/car-spec")
    public ResponseEntity<Map<String, Object>> getCarSpec(
            @RequestParam("carName") String carName,
            HttpSession session) {

        // 로그인 회사코드로 조회 Maker를 결정해 다른 회사 Maker를 임의 조회하지 못하게 처리함.
        UserDto user = AuthUtil.getLoginUser(session);
        Map<String, Object> carSpec = newcarService.getCarSpec(user.getCOMPANY_ID(), carName);
        return ResponseEntity.ok(ApiResponse.withKey("data", carSpec));
    }

    /**
     * 사용본거지와 지역별 차량구분/비교값 기준 공채 매입률 조회함.
     * GET /api/newcar/bond-rate?baseAddress=...&carGb=...&baseValue=...
     */
    @GetMapping("/bond-rate")
    public ResponseEntity<Map<String, Object>> getBondRate(
            @RequestParam("baseAddress") String baseAddress,
            @RequestParam(value = "carGb", defaultValue = "e") String carGb,
            @RequestParam(value = "baseValue", defaultValue = "0") double baseValue,
            HttpSession session) {

        // 로그인 세션 확인 후 TM_BOND의 현재 사용 가능한 매입률만 가져옴.
        AuthUtil.getLoginUser(session);
        Map<String, Object> bondRate = newcarService.getNewcarBondRate(baseAddress, carGb, baseValue);
        return ResponseEntity.ok(ApiResponse.withKey("data", bondRate));
    }
    /**
     * 신규등록 WORK_CD=010 기준 현재 세율정보 조회함.
     * GET /api/newcar/tax-info
     */
    @GetMapping("/tax-info")
    public ResponseEntity<Map<String, Object>> getTaxInfo(HttpSession session) {
        AuthUtil.getLoginUser(session);
        Map<String, Object> taxInfo = newcarService.getNewcarTaxInfo();
        return ResponseEntity.ok(ApiResponse.withKey("data", taxInfo));
    }
    /**
     * 선택 가능한 번호판 목록 조회
     *  POST /api/newcar/numplateList
     */
    @PostMapping("/numplateList")
    public List<String> getNumplateList(
            @RequestBody Map<String, Object> param,
            HttpSession session) {

        UserDto user = AuthUtil.getLoginUser(session);

        return numplateService.getNumplateList(param, user, session);
    }

    
    /**
     *  미사용 번호판 상태복구
     *  POST /api/newcar/numplateRelease
     */
    @PostMapping("/numplateRelease")
    public boolean numplateRelease(
            @RequestBody Map<String, Object> param, HttpSession session) {
    	// 세션 체크
    	UserDto user = AuthUtil.getLoginUser(session);
 		// 미사용 번호판 상태복구
	 	return numplateService.getNumPlateRelease(param, user, session);
    }
    
	/**
	 * 번호판 선택
	 * POST /api/newcar/numplateSelect
	 */
	@PostMapping("/numplateSelect")
	public ApiResponse<Object> selectNumplate(
	        @RequestBody Map<String, Object> param, HttpSession session) {
	
		// 세션 체크
 		UserDto user = AuthUtil.getLoginUser(session);
 		
	 	return numplateService.selectNumplate(param, user, session);
	}
	
    /**
     * 번호판 미사용 처리 
     * POST /api/newcar/updateNumplateUseYn
     */
    @PostMapping("/updateNumplateUseYn")
    public ResponseEntity<Map<String, Object>> updateNumplateUseYn(
            @RequestBody Map<String, Object> param,
            HttpSession session) {

    	// 세션 체크
    	UserDto user = AuthUtil.getLoginUser(session);

    	// 번호판 미사용 처리
    	numplateService.updateNumplateUseYn(param, user);
    	
        return ResponseEntity.ok(ApiResponse.withKey("result", "OK"));
    }
	
	/**
	 * 문자 전송
	 * POST /api/newcar/numplateSms
	 */
	@PostMapping("/numplateSms")
	public ResponseEntity<Map<String, Object>> sendSms(
	        @RequestBody Map<String, Object> param,
	        HttpSession session) {
	
	    UserDto user = AuthUtil.getLoginUser(session);
	    if ("WB001".equals(user.getCOMPANY_ID())) throw new BusinessException("한성 번호선택 창에서 목록을 전송해 주세요.", 409);
	    int result = newcarService.sendNumplateSms(param, user);
	
	    return ResponseEntity.ok(ApiResponse.withKey("result", result));
	}

	/** 셀프등록 문자를 발송하고 신청건을 셀프등록 대상으로 표시한다. */
	@PostMapping("/self-registration/sms")
	public ResponseEntity<Map<String, Object>> sendSelfRegistrationSms(
	        @RequestBody Map<String, Object> param,
	        HttpSession session) {
		UserDto user = AuthUtil.getLoginUser(session);
		Map<String, Object> result = newcarService.sendSelfRegistrationSms(param, user);
		result.put("success", true);
		return ResponseEntity.ok(result);
	}

	/** SP 로그인 권한으로 고객 번호판 조회 토큰을 만들고 선택 문자를 발송한다. */
	@PostMapping("/numplate-selection/send")
	public ResponseEntity<Map<String, Object>> sendNumplateSelection(
			@RequestBody Map<String, Object> param, HttpSession session) {
		UserDto user = AuthUtil.getLoginUser(session);
		return ResponseEntity.ok(ApiResponse.withKey(
				"result", numplateService.sendNumplateSelectionMessage(param, user)));
	}

	/** SP 화면의 5초 폴링 및 모달 재오픈에 사용할 현재 배정 상태를 조회한다. */
	@GetMapping("/numplate-selection/status")
	public ResponseEntity<Map<String, Object>> getNumplateSelectionStatus(
			@RequestParam("serviceId") String serviceId, HttpSession session) {
		UserDto user = AuthUtil.getLoginUser(session);
		return ResponseEntity.ok(ApiResponse.withKey(
				"result", numplateService.getNumplateSelectionStatus(serviceId, user)));
	}

	/** 접수건의 번호판 선택 행동 이력을 조회한다. */
	@GetMapping("/numplate-selection/actions")
	public ResponseEntity<Map<String, Object>> getNumplateActionHistory(
			@RequestParam("serviceId") String serviceId, HttpSession session) {
		UserDto user = AuthUtil.getLoginUser(session);
		return ResponseEntity.ok(ApiResponse.withKey(
				"list", numplateService.getNumplateActionHistory(serviceId, user)));
	}

	/** 고객에게 표시했던 번호 목록과 번호별 현재 사용상태를 조회한다. */
	@GetMapping("/numplate-selection/display-history")
	public ResponseEntity<Map<String, Object>> getNumplateDisplayHistory(
			@RequestParam("serviceId") String serviceId, HttpSession session) {
		UserDto user = AuthUtil.getLoginUser(session);
		return ResponseEntity.ok(ApiResponse.withKey(
				"list", numplateService.getNumplateDisplayHistory(serviceId, user)));
	}

	/** 접수건의 번호판 선택 오류제출 캡쳐 이미지를 조회한다. */
	@GetMapping("/numplate-selection/report-image")
	public ResponseEntity<Resource> getNumplateErrorReportImage(
			@RequestParam("serviceId") String serviceId,
			@RequestParam(value = "seq", required = false) String seq,
			HttpSession session) throws IOException {
		UserDto user = AuthUtil.getLoginUser(session);
		Path path = numplateService.getNumplateErrorReportImage(serviceId, seq, user);
		if (!Files.isRegularFile(path)) {
			return ResponseEntity.notFound().build();
		}
		return ResponseEntity.ok()
				.header(HttpHeaders.CACHE_CONTROL, "no-store")
				.contentType(MediaType.IMAGE_PNG)
				.body(new UrlResource(path.toUri()));
	}

	/**
	 * 신규등록 저장 및 신청
	 * POST /api/newcar/process
	 */
	@PostMapping("/process")
	public Map<String, Object> processNewCar(
	        @RequestBody Map<String, Object> request,
	        HttpSession session) {

		logger.info("[NewcarController] 신규등록 저장 및 신청 요청 - request: {}", request);
	    // 세션 체크
	    UserDto user = AuthUtil.getLoginUser(session);

	    return newcarService.processNewCar(request, user);
	}
	
	/**
	 * 신규현황 다건 신청
	 * POST /api/newcar/request-process
	 */
	@PostMapping("/request-process")
	public ResponseEntity<Map<String, Object>> requestProcess(
	        @RequestBody List<Map<String, Object>> request,
	        HttpSession session) {

	    UserDto user = AuthUtil.getLoginUser(session);

	    newcarService.requestProcess(request, user);

	    return ResponseEntity.ok(ApiResponse.withKey("result", "OK"));
	}

	/** WA 신규현황 금액 재계산 후 기존 신청 처리 */
	@PostMapping("/wa-request-process")
	public ResponseEntity<Map<String, Object>> requestProcessWithCalculation(
	        @RequestBody List<Map<String, Object>> request,
	        HttpSession session) {
	    UserDto user = AuthUtil.getLoginUser(session);
	    newcarService.requestProcessWithCalculation(request, user);
	    return ResponseEntity.ok(ApiResponse.withKey("result", "OK"));
	}

	/** 로그인 회사가 신청 후 번호판 우편발송 대상인지 확인 */
	@GetMapping("/wa/post-numplate-company")
	public ResponseEntity<Map<String, Object>> isWaPostNumplateCompany(HttpSession session) {
	    UserDto user = AuthUtil.getLoginUser(session);
	    return ResponseEntity.ok(ApiResponse.withKey(
	            "data", newcarService.isPostNumplateCompany(user)));
	}

	/** 로그인 회사 범위 안에서 번호판 담당자를 조회 */
	@GetMapping("/wa/numplate-assignee")
	public ResponseEntity<Map<String, Object>> getWaNumplateAssignee(
	        @RequestParam("assignCd") String assignCd,
	        HttpSession session) {
	    UserDto user = AuthUtil.getLoginUser(session);
	    return ResponseEntity.ok(ApiResponse.withKey(
	            "data", newcarService.getWaNumplateAssignee(assignCd, user)));
	}

	/** WA 희망번호 중복 확인 */
	@PostMapping("/wa/numplate/check-duplicate")
	public ResponseEntity<Map<String, Object>> checkWaDuplicateCarNo(
	        @RequestBody Map<String, Object> request,
	        HttpSession session) {
	    UserDto user = AuthUtil.getLoginUser(session);
	    return ResponseEntity.ok(ApiResponse.withKey(
	            "data", newcarService.checkWaDuplicateCarNo(request, user)));
	}

	/** 삭제·반려 신청건에 남은 희망번호 해제 */
	@PostMapping("/wa/numplate/release")
	public ResponseEntity<Map<String, Object>> releaseWaRequestedCarNo(
	        @RequestBody Map<String, Object> request,
	        HttpSession session) {
	    UserDto user = AuthUtil.getLoginUser(session);
	    int updatedCount = newcarService.releaseWaRequestedCarNo(request, user);
	    return ResponseEntity.ok(ApiResponse.withKey("updatedCount", updatedCount));
	}
	
	/**
	 * 채권 및 영수증 조회
	 * GET /api/newcar/bond-info/{serviceId}
	 */
	@GetMapping("/bond-info/{serviceId}")
	public ResponseEntity<Map<String, Object>> selectBondInfo(
	        @PathVariable("serviceId") String serviceId,
	        HttpSession session) {
	    UserDto user = AuthUtil.getLoginUser(session);
	    return ResponseEntity.ok(newcarService.selectBondInfo(serviceId, user));
	}

    private void validatePdfUploadCompany(UserDto user) {
        String companyId = Objects.toString(user.getCOMPANY_ID(), "").trim().toUpperCase();
        if (!companyId.contains("WB")) {
            throw new BusinessException("제작증 업로드는 WB 기업만 사용할 수 있습니다.", 403);
        }
    }
    private List<String> toStringList(Object value, String fieldName) {
        if (!(value instanceof List<?>)) {
            throw new BusinessException(fieldName + " 값이 올바르지 않습니다.", 400);
        }

        List<?> rawList = (List<?>) value;
        List<String> result = new ArrayList<>();
        for (Object item : rawList) {
            if (item == null || String.valueOf(item).isBlank()) {
                throw new BusinessException(fieldName + "에 빈 값이 포함되어 있습니다.", 400);
            }
            result.add(String.valueOf(item).trim());
        }

        if (result.isEmpty()) {
            throw new BusinessException(fieldName + " 값이 없습니다.", 400);
        }

        return result;
    }
    
	/**
	 *  첨부파일 목록 조회
	 * GET /api/newcar/wa-attach-files?serviceId=...
	 */
	@GetMapping("/wa-attach-files")
	public ResponseEntity<Map<String, Object>> getWaNewcarAttachFiles(
	        @RequestParam("serviceId") String serviceId,
	        HttpSession session) {
	
	    logger.info("[NewcarController] WA 신규등록 첨부파일 조회 - serviceId: {}", serviceId);
	
	    UserDto user = AuthUtil.getLoginUser(session);
	
	    List<Map<String, Object>> list =
	    		attachService.getAttachFiles(serviceId, null, user);
	
	    return ResponseEntity.ok(ApiResponse.withKey("list", list));
	}
	
	
    /**
     * WA 신규등록 첨부파일 업로드
     * POST /api/newcar/wa-attach-upload
     */
    @PostMapping("/wa-attach-upload")
    public ResponseEntity<Map<String, Object>> uploadWaNewcarAttachFile(
            @RequestParam("serviceId") String serviceId,
            @RequestParam("code") String code,
            @RequestParam(value = "duplicateMinor", defaultValue = "N") String duplicateMinor,
            @RequestParam("docName") String docName,
            @RequestParam("gubun") String gubun,
            @RequestParam("file") MultipartFile file,
            HttpSession session
    ) { 
    	
    	logger.info("[NewcarController] WA 신규등록 첨부파일 업로드 - serviceId: {}, code: {}, gubun: {}, docName: {}", serviceId, code, gubun);

        UserDto user = AuthUtil.getLoginUser(session);

        List<Map<String, Object>> list 
        	= attachService.uploadAttachFile(serviceId, code, gubun, duplicateMinor, docName, file, user, null);

        return ResponseEntity.ok(ApiResponse.withKey("list", list));
    }
	
	
    /**
     * WA 신규등록 첨부파일 보기(실제 사진 불러오는 용도)
     * GET /api/newcar/wa-attach-view?serviceId=...&fileName=...
     */
    @GetMapping("/wa-attach-view")
    public ResponseEntity<Resource> viewAttachFile(
            @RequestParam("serviceId") String serviceId,
            @RequestParam("fileName") String fileName,
            HttpSession session
    ) throws Exception {
        UserDto user = AuthUtil.getLoginUser(session);
        return attachService.viewWaAttachFile(serviceId, null, fileName, user);
    }
    
    @GetMapping("/carpaper/download")
    public ResponseEntity<Resource> download(
    		@RequestParam("date") String date,
    	    @RequestParam("carNo") String carNo) throws IOException {
    	
    	String serverIp = attachService.getServerAddress("IP");
    	
        // 자동메일에서도 같은 등록증 경로 규칙을 사용한다.
        Path path = CarPaperFiles.resolve(serverIp, date, carNo);
        
        if (!Files.exists(path)) {
            return ResponseEntity.notFound().build();
        }

        Resource resource = new UrlResource(path.toUri());

        return ResponseEntity.ok()
                .header(
                    HttpHeaders.CONTENT_DISPOSITION,
                    ContentDisposition.attachment()
                            .filename(carNo + ".pdf", StandardCharsets.UTF_8)
                            .build()
                            .toString()
                )
                .contentType(MediaType.APPLICATION_PDF)
                .body(resource);
    }
    
    /**
     * 번호판 미사용 처리 
     * POST /api/newcar/change-su
     */
    @PostMapping("/change-su")
    public ResponseEntity<Map<String, Object>> updateChangeSu(
            @RequestBody Map<String, Object> param,
            HttpSession session) {

    	// 세션 체크
    	UserDto user = AuthUtil.getLoginUser(session);

    	// 담당자 변경 처리
    	newcarService.updateChangeSu(param, user);
    	
        return ResponseEntity.ok(ApiResponse.withKey("result", "OK"));
    }
    
    /**
     * 취소요청
     * POST /api/newcar/cancel
     */
    @PostMapping("/cancel")
    public ResponseEntity<Map<String, Object>> cancel(
            @RequestBody Map<String, Object> param,
            HttpSession session) {

    	// 세션 체크
    	UserDto user = AuthUtil.getLoginUser(session);

    	// 취소요청
    	newcarService.cancel(param, user);
    	
        return ResponseEntity.ok(ApiResponse.withKey("result", "OK"));
    }
}


