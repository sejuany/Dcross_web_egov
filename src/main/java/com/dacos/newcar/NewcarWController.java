package com.dacos.newcar;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.Map;

import org.springframework.core.io.Resource;
import org.springframework.core.io.UrlResource;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import com.dacos.auth.dto.UserDto;
import com.dacos.common.ApiResponse;
import com.dacos.common.util.AuthUtil;
import jakarta.servlet.http.HttpSession;

@RestController
@RequestMapping("/api/newcar/w")
public class NewcarWController {
    private final NewcarWService service;
    private final Wb001PlateService plates;

    public NewcarWController(NewcarWService service, Wb001PlateService plates) {
        this.service = service;
        this.plates = plates;
    }

    @PostMapping("/plates")
    public ApiResponse<Map<String, Object>> plates(@RequestBody Map<String, Object> request, HttpSession session) {
        return ApiResponse.ok(plates.process(request, AuthUtil.getLoginUser(session)));
    }

    @GetMapping("/low-pollution-kind")
    public ApiResponse<String> getLowPollutionKind(@RequestParam("nst") String nst, HttpSession session) {
        return ApiResponse.ok(service.getLowPollutionKind(nst, AuthUtil.getLoginUser(session)));
    }

    @GetMapping("/nst-spec")
    public ApiResponse<Map<String, Object>> getNstSpec(@RequestParam("nst") String nst,
            @RequestParam(name = "forEstimate", defaultValue = "false") boolean forEstimate,
            @RequestParam(name = "specKey", defaultValue = "") String specKey, HttpSession session) {
        UserDto user = AuthUtil.getLoginUser(session);
        return ApiResponse.ok(forEstimate
                ? service.getEstimateNstSpec(nst, specKey, user)
                : service.getNstSpec(nst, user));
    }

    @PostMapping(value = "/process", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Map<String, Object> process(@RequestPart("request") Map<String, Object> request,
            @RequestParam("action") String action,
            @RequestPart(value = "productionCertificate", required = false) MultipartFile file,
            HttpSession session) {
        return service.process(request, action, file, AuthUtil.getLoginUser(session));
    }

    @GetMapping("/carpaper")
    public ResponseEntity<Resource> registrationPaper(@RequestParam("serviceId") String serviceId,
            HttpSession session) throws IOException {
        Path path = service.registrationPaper(serviceId, AuthUtil.getLoginUser(session), false);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .contentType(MediaType.APPLICATION_PDF).body(new UrlResource(path.toUri()));
    }

    @GetMapping("/carpaper/tif")
    public ResponseEntity<byte[]> registrationPaperTiff(@RequestParam("serviceId") String serviceId,
            HttpSession session) throws IOException {
        Path path = service.registrationPaper(serviceId, AuthUtil.getLoginUser(session), true);
        String name = path.getFileName().toString().replaceFirst("\\.pdf$", ".tif");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                        .filename(name, StandardCharsets.UTF_8).build().toString())
                .contentType(MediaType.parseMediaType("image/tiff")).body(CarPaperFiles.toTiff(path));
    }
}
