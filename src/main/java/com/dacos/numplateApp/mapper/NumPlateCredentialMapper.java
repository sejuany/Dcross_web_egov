package com.dacos.numplateApp.mapper;

import java.util.List;
import java.util.Map;

import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface NumPlateCredentialMapper {

    List<Map<String, Object>> findActiveManager(String phone);

    List<Map<String, Object>> lockActiveManager(String phone);

    List<Map<String, Object>> findActiveManagers();

    List<Long> findActiveVersions(String phone);

    int issuePasswordLink(Map<String, Object> params);

    Map<String, Object> findValidPasswordLink(String tokenHash);

    int consumePasswordLink(Map<String, Object> params);

    int updatePassword(Map<String, Object> params);

    int revokePasskeys(String phoneHash);
}
