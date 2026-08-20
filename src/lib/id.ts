import * as Crypto from 'expo-crypto';

/** 서버/로컬 공용 uuid v4. */
export function newId(): string {
  return Crypto.randomUUID();
}

/** 기본 제공 운동처럼 재설치 후에도 같아야 하는 id. */
export function seedId(slug: string): string {
  return `seed:${slug}`;
}

export function isSeedId(id: string): boolean {
  return id.startsWith('seed:');
}
