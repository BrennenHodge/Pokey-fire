import * as SQLite from 'expo-sqlite';
import { sqliteDb } from './sqlite';

export async function openDb() {
  return sqliteDb(await SQLite.openDatabaseAsync('pokey-fire.db'));
}
