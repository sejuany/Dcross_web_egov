package com.dacos.constructequip.dto;

import java.util.List;

import lombok.Data;

/**
 * 건설기계 검색 요청 DTO
 */
@Data
public class ConstructEquipSearchRequest {
    private String START_DT;
    private String END_DT;
    private String WORK_CD;
    private String COMPANY_ID;
    private List<String> COMPANY_IDS;
    private String BRANCH_ID;
    private String SANGSA_ID;
    private String MEMBER_ID;
    private String PROC_ST;
    private String JUDGE_ST;
    private String CAR_NO;
    private String PAY_NM;
    private String PAY_ST;
    private String GOVT_ID;
    private String AUTO_YN;
    private String READ_YN;
    private String IMPO_YN;
    private String ORDERBY;
    private String CUSTOMER_NM;
    private String TIME_DVSN;
}
