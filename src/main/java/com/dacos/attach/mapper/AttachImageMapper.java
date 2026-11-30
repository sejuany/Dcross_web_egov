package com.dacos.attach.mapper;

import java.util.List;
import java.util.Map;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

@Mapper
public interface AttachImageMapper {
    List<String> getAllowedIpDetails(@Param("COMPANY_ID") String companyId);
    long countImages(Map<String, Object> param);
    List<Map<String, Object>> getImages(Map<String, Object> param);
    Map<String, Object> getImageTarget(Map<String, Object> param);
}
