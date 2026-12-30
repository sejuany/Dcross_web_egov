package com.dacos.newcar.mapper;

import java.util.List;
import java.util.Map;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import com.dacos.newcar.dto.NewcarSearchRequest;

/**
 * 신차 등록 관련 MyBatis 매퍼 인터페이스
 */
@Mapper
public interface NewcarMapper {

    /**
     * 신차 등록 목록 조회
     * @param request 검색 조건 DTO
     * @return 신차 목록
     */
    List<Map<String, Object>> getNewCarList(NewcarSearchRequest request);

    List<Map<String, Object>> getWb001NewCarList(NewcarSearchRequest request);

    /** WA 전용 신규신청현황 목록 조회 */
    List<Map<String, Object>> getWaNewCarList(NewcarSearchRequest request);

    List<Map<String, Object>> getInitialSearchTeams();

    /** DACOS 딜러시스템 기업 조회조건 */
    List<Map<String, Object>> getWaCompanyOptions();

    /** WA CA 전용 개인정보 엑셀 항목 조회 */
    List<Map<String, Object>> getWaPrivacyExcelInfoList(
            @Param("SERVICE_IDS") List<String> serviceIds,
            @Param("WORK_CD") String workCd);

    /**
     * 신차 등록 상세 조회
     * @param serviceId 서비스 ID
     * @return 상세 정보 (Map으로 반환하여 모든 컬럼 포함)
     */
    Map<String, Object> getNewCarDetail(String serviceId);

    Map<String, Object> getLeaseAddressNotificationTarget(@Param("serviceId") String serviceId);

    int appendLeaseAddressRequestMemo(@Param("serviceId") String serviceId,
            @Param("baseBranchId") String baseBranchId, @Param("procCd") String procCd, @Param("memo") String memo);

    String getLeaseAddressRequestMemo(@Param("serviceId") String serviceId);
    /** 회사별 Maker와 차량명 기준 차량제원 조회함 */
    Map<String, Object> getCarSpec(
            @Param("maker") String maker,
            @Param("carName") String carName);
    /** 사용본거지와 차량구분/배기량에 맞는 유효 공채 매입률 조회함 */
    Map<String, Object> getBondRate(
            @Param("baseAddress") String baseAddress,
            @Param("carGb") String carGb,
            @Param("baseValue") double baseValue);
    /** 운영 프로시저의 친환경 감면 기준코드 조회함 */
    Map<String, Object> getEstimateCodeConfig();
    
    /** 다건 상태 변경 */
    int updateProcSt(@Param("SERVICE_IDS") List<String> serviceIds, @Param("PROC_ST") String procSt);
    
    /** 희망 차량번호 변경 */
    int updateReqCarNo(@Param("SERVICE_ID") String serviceId, @Param("REQ_CAR_NO") String reqCarNo);

    /** 셀프등록 문자 발송 후 진행 중 표시 */
    int updateSelfYn(@Param("SERVICE_ID") String serviceId);

    /** 등록완료 메일 발송 성공 표시 */
    int updateRegistrationMailSent(@Param("SERVICE_ID") String serviceId);

    /** 접수건의 회사 ID로 등록증 메일 제목에 표시할 회원사명을 조회한다. */
    String getRegistrationMailCompanyName(@Param("COMPANY_ID") String companyId);

    Map<String, Object> selectNewcarApplicationNumplateAlert(@Param("SERVICE_ID") String serviceId);

    /** 신청 시 폴스타 등록 임박 건의 미납/번호 미선택 알림을 당일 중복 없이 등록한다. */
    int insertNewcarApplicationNumplateAlert(
            @Param("SERVICE_ID") String serviceId,
            @Param("CARID_NO") String carIdNo,
            @Param("CONTENT_TX") String content,
            @Param("COMPANY_ID") String companyId,
            @Param("ALERT_KIND") String alertKind,
            @Param("BUSINESS_DAYS_LEFT") int businessDaysLeft);
    
    /**
     *  신규등록 기본정보 초기화
     */
    Map<String, Object> initNewCar();
	
	/** 소유자 정보 (SERVICE_ID 기반) */
    List<Map<String, Object>> getOwnerInfoList(Map<String, Object> param);
	
	/** 지점 목록 (COMPANY_ID 필요) */
	List<Map<String, Object>> getBranchList(Map<String, Object> param);
	
	/** 본거지 목록 (COMPANY_ID 필요) */
	List<Map<String, Object>> getBaseList(Map<String, Object> param);

	boolean canEditNumplateDelivery(
			@Param("LOGIN_ID") String loginId,
			@Param("COMPANY_ID") String companyId,
			@Param("BRANCH_ID") String branchId);

	/** 로그인 회사 지점에 연결된 번호판 담당자 조회 */
	Map<String, Object> getNumplateAssignee(
			@Param("COMPANY_ID") String companyId,
			@Param("BRANCH_ID") String branchId);

	/** 선택 번호판을 사용 중인 다른 신청건 조회 */
	Map<String, Object> checkDuplicateCarNo(
			@Param("SERVICE_ID") String serviceId,
			@Param("REQ_CAR_NO") String requestedCarNo);

	/** 삭제·반려 신청건에 남은 희망번호 해제 */
	int releaseRequestedCarNo(Map<String, Object> param);
	
	/** 번호판 정보 (SERVICE_ID 기반) */
	Map<String, Object> getTrCarNoDetach(Map<String, Object> param);

    int updateRegistrationDeliveryAddress(@Param("SERVICE_ID") String serviceId,
            @Param("CARP_ADDRESS") String address, @Param("CARP_ADDRESS_DT") String detail,
            @Param("CARP_POST_NO") String postNo);
	
    Map<String, Object> getRegistrationDeliveryAddressNotificationTarget(@Param("SERVICE_ID") String serviceId);

    int updateWaRegistrationDate(@Param("serviceId") String serviceId, @Param("companyId") String companyId,
            @Param("previousDate") String previousDate, @Param("registrationDate") String registrationDate);

	/** 번호판 리스트 (복합조건) */
	List<String> getNumPlateList(Map<String, Object> param);
	
	void callAvailNumplate(Map<String, Object> param);
	
	void updateNumplate(Map<String, Object> param);
	
	void createSms(Map<String, Object> param);
	
	int updateBpayYn(Map<String, Object> param);
	
    Map<String, Object> getNumSearchInfo(); 

	/** 신규등록 보험 접수 대상 정보 조회 */
	Map<String, Object> selectNewcarInsuranceTarget(@Param("SERVICE_ID") String serviceId);

	/** 신규등록 보험 확인 요청 저장 */
	int insertNewcarInsurance(Map<String, Object> param);
}
