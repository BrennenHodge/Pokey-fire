// Pictures as pixels, and pixels as pictures, in the phone apps. All of it runs natively: JavaScript would take seconds.
import { Platform } from 'react-native';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Images } from 'react-native-nitro-image';

const android = Platform.OS === 'android';
const fileUri = (path) => (path.startsWith('file:') ? path : `file://${path}`);

/** Which byte of a pixel is red, green and blue. Android always has them in that order in memory, whatever the format is called. */
const orderOf = (format) => (android ? [0, 1, 2] : ['R', 'G', 'B'].map((colour) => format.toUpperCase().indexOf(colour)));

async function frameOf(image) {
  try {
    const { buffer, width, height, pixelFormat } = await image.toRawPixelDataAsync();
    return { data: new Uint8Array(buffer), width, height, order: orderOf(pixelFormat) };
  } finally {
    image.dispose();
  }
}

function toBytes(base64) {
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

/** One of the app's own pictures (a data URL) as a frame for public/scan/engine.js. */
export async function frameOfDataUrl(source) {
  const { buffer } = toBytes(String(source).replace(/^data:[^,]*,/, ''));
  return frameOf(await Images.loadFromEncodedImageDataAsync({ buffer, width: 0, height: 0, imageFormat: 'jpg' }));
}

/** One of the owner's photos, the right way up and no bigger than it needs to be: { uri, width, height, frame() }. */
export async function openPhoto({ uri, width, height }, longest) {
  const ctx = ImageManipulator.manipulate(uri);
  if (Math.max(width, height) > longest) ctx.resize(width > height ? { width: longest } : { height: longest });
  const image = await ctx.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.92 });
  image.release?.();
  ctx.release?.();
  return { uri: saved.uri, width: saved.width, height: saved.height, frame: async () => frameOf(await Images.loadFromFileAsync(saved.uri)) };
}

/** A camera frame (see engine.js) as a picture, still turned the way the camera had it. The frame can go once this returns. */
export function saveFrame({ data, width, height, stride = width * 4 }) {
  const rows = Math.min(height, Math.floor(data.byteLength / stride));
  // Android's pictures are laid out like its camera frames, and this is the name that copies them as they are.
  const loading = Images.loadFromRawPixelDataAsync({ buffer: data.buffer, width: stride / 4, height: rows, pixelFormat: 'BGRA' });
  return loading.then(async (image) => {
    try {
      return { uri: fileUri(await image.saveToTemporaryFileAsync('jpg', 93)), width: stride / 4, height: rows };
    } finally {
      image.dispose();
    }
  });
}

export function discard({ uri }) {
  try {
    new File(uri).delete();
  } catch {
    // the phone clears its temporary files by itself
  }
}
