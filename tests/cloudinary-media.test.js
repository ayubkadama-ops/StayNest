import assert from 'node:assert/strict';
import test from 'node:test';

test('Cloudinary video uploads use the video resource type', async () => {
  const keys = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'];
  const previousEnvironment = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  const { cloudinary } = await import('../server/cloudinary.js');
  const previousConfig = cloudinary.config();
  const originalUploadStream = cloudinary.uploader.upload_stream;
  const uploadOptions = [];

  process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
  process.env.CLOUDINARY_API_KEY = 'test-key';
  process.env.CLOUDINARY_API_SECRET = 'test-secret';
  try {
    const { uploadCloudinaryVideo } = await import(`../server/cloudinary.js?video-test=${Date.now()}`);
    cloudinary.config({
      cloud_name: 'test-cloud',
      api_key: 'test-key',
      api_secret: 'test-secret',
      secure: true
    });
    cloudinary.uploader.upload_stream = (options, callback) => {
      uploadOptions.push(options);
      return {
        end: () => callback(null, {
          public_id: options.public_id,
          secure_url: `https://res.cloudinary.com/test-cloud/video/upload/${options.public_id}.mp4`
        })
      };
    };

    const uploaded = await uploadCloudinaryVideo(Buffer.from('video'), { public_id: 'listings/1/test' });
    assert.equal(uploadOptions[0].resource_type, 'video');
    assert.equal(uploaded.public_id, 'listings/1/test');
    assert.match(uploaded.secure_url, /\/video\/upload\//);
  } finally {
    cloudinary.uploader.upload_stream = originalUploadStream;
    cloudinary.config(previousConfig);
    for (const key of keys) {
      if (previousEnvironment[key] === undefined) delete process.env[key];
      else process.env[key] = previousEnvironment[key];
    }
  }
});
