package com.dacos.constructequip.mapper;

import java.util.List;
import java.util.Map;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import com.dacos.constructequip.dto.ConstructEquipSearchRequest;

@Mapper
public interface ConstructEquipMapper {

    List<Map<String, Object>> getCeMortRegList(ConstructEquipSearchRequest request);
    Map<String, Object> getCeMortRegDetail(String serviceId);
    List<Map<String, Object>> getCeMortErsList(ConstructEquipSearchRequest request);
    List<Map<String, Object>> getCeMortErsGroupList(ConstructEquipSearchRequest request);

    Map<String, Object> getCeMortErsService(@Param("serviceId") String serviceId);
    Map<String, Object> getCeMortErsMortgage(@Param("serviceId") String serviceId);
    Map<String, Object> getCeMortErsCarInfo(@Param("serviceId") String serviceId);
    List<Map<String, Object>> getCeMortErsPayments(@Param("serviceId") String serviceId);
    Map<String, Object> getCeMortErsSmsInfo(
            @Param("serviceId") String serviceId, @Param("dstaddr") String dstaddr);
    List<Map<String, Object>> getCeMortErsDuplicates(Map<String, Object> request);

    String nextCeMortErsSequence();
    int insertCeMortErsService(Map<String, Object> request);
    int insertCeMortErsMortgage(Map<String, Object> request);
    int insertCeMortErsCarInfo(Map<String, Object> request);
    int insertCeMortErsPayment(Map<String, Object> request);
    int updateCeMortErsService(Map<String, Object> request);
    int updateCeMortErsMortgage(Map<String, Object> request);
    int updateCeMortErsCarInfo(Map<String, Object> request);
    int updateCeMortErsSmsInfo(Map<String, Object> request);
    int updateCeMortErsReimpose(Map<String, Object> request);
    int deleteCeMortErsPayments(@Param("serviceId") String serviceId);
    void processCeMortErsVBank(Map<String, Object> request);
}
