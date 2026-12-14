export const ATTACH_IMAGE_API = '/api/attach/images';
export const ATTACH_IMAGE_LOGIN = '/numplateapp/login?mode=images';
export const LEGACY_ATTACH_IMAGE_LOGIN = '/numplateapp/login2';
export const ATTACH_IMAGE_LIST = '/numplateapp/images';
export const LEGACY_ATTACH_IMAGE_LIST = '/numplate/attach-image-list';

export const isAttachImageApiPath = (path) =>
  path === ATTACH_IMAGE_API || path.startsWith(`${ATTACH_IMAGE_API}/`);
