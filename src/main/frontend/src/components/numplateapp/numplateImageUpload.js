import imageCompression from 'browser-image-compression';

const MAX_BYTES = 10 * 1024 * 1024;
export class NumplateImageError extends Error {}

/** 사진·마스킹된 신분증·서명을 같은 형식으로 전송한다. 외부 CDN은 사용하지 않는다. */
export async function toNumplateWebp(file) {
  if (!file?.size) throw new NumplateImageError('등록할 사진을 선택해 주세요.');
  if (file.size > MAX_BYTES) throw new NumplateImageError('10MB 이하 사진만 등록할 수 있습니다.');
  // 캔버스에서 직접 생성한 WebP는 다시 손실 압축하지 않는다. 실제 형식은 서버에서 재검증한다.
  if (file.type === 'image/webp') return file;
  let converted;
  try {
    converted = await imageCompression(file, {
      fileType: 'image/webp', initialQuality: 0.8, maxSizeMB: 10,
      alwaysKeepResolution: true, useWebWorker: false,
    });
  } catch {
    throw new NumplateImageError('사진을 WebP로 변환하지 못했습니다. 사진을 다시 선택해 주세요.');
  }
  if (converted.type !== 'image/webp' || !converted.size) {
    throw new NumplateImageError('WebP 변환을 지원하는 최신 Chrome 브라우저에서 다시 시도해 주세요.');
  }
  if (converted.size > MAX_BYTES) throw new NumplateImageError('변환된 사진은 10MB 이하만 등록할 수 있습니다.');
  return new File([converted], `${(file.name || 'photo').replace(/\.[^.]+$/, '')}.webp`, { type: 'image/webp' });
}
