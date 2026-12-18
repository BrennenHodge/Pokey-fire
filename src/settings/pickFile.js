import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { decodeFile } from './importInfo';

/** Asks for a file: { name, text }, or null if none was chosen. Throws a message fit to show. */
export async function pickFile() {
  const { canceled, assets } = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
  if (canceled) return null;
  return { name: assets[0].name, text: decodeFile(await new File(assets[0].uri).bytes()) };
}
