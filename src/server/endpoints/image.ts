import {fixturesEnabled} from '@/server/env';
import {imageFileParam, imageSizeParam, notFound, queryParams} from '@/server/http/params';
import {withBytes} from '@/server/http/respond';
import {IMAGE_MAX_BYTES, loadImage} from '@/server/tmdb/images';

export const imageRoute = withBytes('img', {deadlineMs: 12_000, maxBytes: IMAGE_MAX_BYTES, pool: 'img'}, async ({url, params, signal, budget}) => {
  queryParams(url, []);
  const size = imageSizeParam(params.size);
  const file = imageFileParam(params.file);
  if (fixturesEnabled()) throw notFound('Images are not served in fixture mode.');
  const image = await loadImage(size, file, signal, budget);
  return {bytes: image.bytes, contentType: image.contentType, policy: 'image', source: 'upstream'};
});
