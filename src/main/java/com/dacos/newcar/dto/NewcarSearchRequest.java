package com.dacos.newcar.dto;

import java.util.List;

import com.fasterxml.jackson.annotation.JsonIgnore;

import lombok.Data;
import lombok.Getter;

/**
 * 신차 등록 목록 검색 요청 DTO
 */
@Data
public class NewcarSearchRequest {
    /** 조회 시작일 (YYYYMMDD) */
    private String START_DT;
    /** 조회 종료일 (YYYYMMDD) */
    private String END_DT;
    /** 등록일자 (YYYYMMDD) */
    private String REGIST_DATE;
    /** 조회 날짜 기준 */
    private String DATE_CD;
    /** 업무 구분 코드 */
    private String WORK_CD;
    /** 대리점 ID */
    private String COMPANY_ID;
    /** 포함할 대리점 ID 목록 (콤마 구분) */
    private String IN_COMPANY_ID;
    /** 제외할 대리점 ID 목록 (콤마 구분) */
    private String NOT_IN_COMPANY_ID;
    /** 지점 ID */
    private String BRANCH_ID;
    /** 영업사원 ID */
    private String SANGSA_ID;
    /** 처리 상태 */
    private String PROC_ST;
    /** 한성 화면에 표시되는 처리상태 */
    private String STATUS_LABEL;
    /** 심사 상태 */
    private String JUDGE_ST;
    /** 차량 번호 */
    private String CAR_NO;
    /** 납입 상태 */
    private String PAY_ST;
    /** 등록/납부 구분 */
    private String PAY_GB;
    /** 관청 ID */
    private String GOVT_ID;
    /** 번호판 처리 상태 */
    private String NUM_PROC_ST;
    /** 탁송 구분 (콤마 구분) */
    private String DELIVERY_GB;
    /** WA Space 구분 */
    private String SPACE_TYPE;
    /** 시간 구분 (콤마 구분) */
    private String TIME_DVSN;
    /** 고객명 */
    private String CUSTOMER_NM;
    /** 주문번호 */
    private String LINK_ID;
    /** 담당자명 */
    private String USER_NM;
    /** 삼천리 감면 대상 검색: 전체는 공백, Y는 00 외 코드, N은 미적용 */
    private String NTAX_YN;
    /** 가상계좌 번호 */
    private String VBANK_NO;
    /** 기타 구분 */
    private String ETC_GB_GU;
    /** 열람 여부 */
    private String READ_YN;
    /** 회원 구분 */
    private String MEMBER_GB;
    /** 회원 아이디 */
    private String MEMBER_ID;

    /** 아래 필드는 로그인 세션으로만 생성하며 요청 JSON에서는 받지 않는다. */
    @JsonIgnore
    @Getter(onMethod_ = @JsonIgnore)
    private String AUTH_SCOPE;
    @JsonIgnore
    @Getter(onMethod_ = @JsonIgnore)
    private String AUTH_COMPANY_ID;
    @JsonIgnore
    @Getter(onMethod_ = @JsonIgnore)
    private String AUTH_BRANCH_ID;
    @JsonIgnore
    @Getter(onMethod_ = @JsonIgnore)
    private String AUTH_SANGSA_ID;
    @JsonIgnore
    @Getter(onMethod_ = @JsonIgnore)
    private String AUTH_MEMBER_ID;
    @JsonIgnore
    @Getter(onMethod_ = @JsonIgnore)
    private String AUTH_GOVT_ID;
    @JsonIgnore
    @Getter(onMethod_ = @JsonIgnore)
    private List<String> AUTH_COMPANY_IDS;

    @JsonIgnore
    @Getter(onMethod_ = @JsonIgnore)
    private boolean CARP_POST_ONLY;
}
