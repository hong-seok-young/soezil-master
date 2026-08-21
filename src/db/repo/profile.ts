/**
 * 프로필 repo. 사용자당 한 행(UNIQUE(user_id))만 존재한다.
 *
 * 화면은 프로필이 없는 상태를 신경 쓰지 않아도 되도록, getProfile() 이 없으면 기본값 행을 만들어 준다.
 * 여러 화면이 동시에 마운트되며 겹쳐 호출될 수 있으므로 INSERT 는 항상 ON CONFLICT 로 막는다.
 */
import { currentUserId } from '@/db/repo/user';
import { buildUpdate, first, fromBool, nowMs, run, toBool, type SQLParam } from '@/db/sql';
import { newId } from '@/lib/id';
import type { Gender, Profile, Unit } from '@/types/models';

const COLS =
  'id, user_id, nickname, gender, birth_year, height_cm, unit, goal, weekly_goal_days, ' +
  'avatar_emoji, updated_at, deleted_at, dirty';

/** 처음 만들어지는 프로필의 기본값. */
const DEFAULTS = {
  nickname: '',
  unit: 'kg' as Unit,
  weeklyGoalDays: 4,
};

const GENDERS: readonly Gender[] = ['male', 'female', 'other'];

type ProfileRow = {
  id: string;
  user_id: string;
  nickname: string;
  gender: string | null;
  birth_year: number | null;
  height_cm: number | null;
  unit: string;
  goal: string | null;
  weekly_goal_days: number;
  avatar_emoji: string | null;
  updated_at: number;
  deleted_at: number | null;
  dirty: number;
};

function mapRow(r: ProfileRow): Profile {
  return {
    id: r.id,
    userId: r.user_id,
    nickname: r.nickname,
    gender: GENDERS.includes(r.gender as Gender) ? (r.gender as Gender) : null,
    birthYear: r.birth_year,
    heightCm: r.height_cm,
    unit: r.unit === 'lb' ? 'lb' : 'kg',
    goal: r.goal,
    weeklyGoalDays: r.weekly_goal_days,
    avatarEmoji: r.avatar_emoji,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
    dirty: toBool(r.dirty),
  };
}

async function selectProfile(userId: string): Promise<ProfileRow | null> {
  return first<ProfileRow>(`SELECT ${COLS} FROM profile WHERE user_id = ? AND deleted_at IS NULL`, [
    userId,
  ]);
}

/** 없으면 기본값으로 만들어서 반환한다(절대 null 을 주지 않는다). */
export async function getProfile(): Promise<Profile> {
  const userId = currentUserId();
  const existing = await selectProfile(userId);
  if (existing) return mapRow(existing);

  const now = nowMs();
  // UNIQUE(user_id) 는 tombstone 을 구분하지 않으므로, 지워진 프로필이 남아 있으면 그 행을 되살린다.
  // 동시에 두 번 불려도 두 번째 호출은 DO UPDATE 로 흘러가 예외 없이 끝난다.
  await run(
    `INSERT INTO profile
       (id, user_id, nickname, gender, birth_year, height_cm, unit, goal, weekly_goal_days,
        avatar_emoji, updated_at, deleted_at, dirty)
     VALUES (?, ?, ?, NULL, NULL, NULL, ?, NULL, ?, NULL, ?, NULL, 1)
     ON CONFLICT(user_id) DO UPDATE SET deleted_at = NULL, updated_at = ?, dirty = 1`,
    [newId(), userId, DEFAULTS.nickname, DEFAULTS.unit, DEFAULTS.weeklyGoalDays, now, now],
  );

  const created = await selectProfile(userId);
  if (!created) throw new Error('프로필을 만들 수 없습니다.');
  return mapRow(created);
}

const PATCH_COLUMNS: Partial<Record<keyof Profile, string>> = {
  nickname: 'nickname',
  gender: 'gender',
  birthYear: 'birth_year',
  heightCm: 'height_cm',
  unit: 'unit',
  goal: 'goal',
  weeklyGoalDays: 'weekly_goal_days',
  avatarEmoji: 'avatar_emoji',
};

/** 화면에서 넘어온 값이 스키마 범위를 벗어나지 않게 다듬는다. */
function normalize(key: keyof Profile, value: unknown): SQLParam {
  switch (key) {
    case 'nickname':
      return typeof value === 'string' ? value.trim().slice(0, 20) : DEFAULTS.nickname;
    case 'gender':
      return GENDERS.includes(value as Gender) ? (value as Gender) : null;
    case 'birthYear': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return null;
      const year = Math.round(value);
      // 달력에서 고를 수 없는 값이 들어오면 저장하지 않는다(나이 표시가 깨진다).
      return year >= 1900 && year <= new Date().getFullYear() ? year : null;
    }
    case 'heightCm': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return null;
      return value >= 80 && value <= 250 ? Math.round(value * 10) / 10 : null;
    }
    case 'unit':
      return value === 'lb' ? 'lb' : 'kg';
    case 'goal': {
      if (typeof value !== 'string') return null;
      const goal = value.trim();
      return goal.length > 0 ? goal.slice(0, 20) : null;
    }
    case 'weeklyGoalDays': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULTS.weeklyGoalDays;
      return Math.min(7, Math.max(1, Math.round(value)));
    }
    case 'avatarEmoji': {
      if (typeof value !== 'string') return null;
      const emoji = [...value.trim()][0];
      return emoji ?? null;
    }
    default:
      return null;
  }
}

export async function updateProfile(patch: Partial<Profile>): Promise<Profile> {
  // 행이 없으면 먼저 만든다. 그래야 patch 하나로 첫 저장까지 처리된다.
  const current = await getProfile();

  const data: Record<string, SQLParam> = {};
  for (const key of Object.keys(patch) as (keyof Profile)[]) {
    const column = PATCH_COLUMNS[key];
    if (!column) continue; // id/user_id/동기화 메타는 여기서 건드리지 않는다.
    if (patch[key] === undefined) continue;
    data[column] = normalize(key, patch[key]);
  }
  if (Object.keys(data).length === 0) return current;

  const { sql, params } = buildUpdate('profile', current.id, data);
  await run(sql, params);

  const updated = await selectProfile(current.userId);
  if (!updated) throw new Error('프로필을 저장할 수 없습니다.');
  return mapRow(updated);
}

/**
 * 표시 단위. 프로필이 없을 때 행을 만들지 않는다(조회에 쓰기가 섞이면 시작 순서에 따라 결과가 달라진다).
 * 설정 스토어(@/store/settings)가 실제 표시 단위의 정본이고, 이 값은 클라우드에 남기는 사본이다.
 */
export async function getUnit(): Promise<Unit> {
  const row = await first<{ unit: string }>(
    'SELECT unit FROM profile WHERE user_id = ? AND deleted_at IS NULL',
    [currentUserId()],
  );
  return row?.unit === 'lb' ? 'lb' : 'kg';
}

/** 백업/동기화가 프로필 행을 그대로 넣을 때 쓴다(정규화 없이 통째로 저장). */
export async function replaceProfile(profile: Profile): Promise<void> {
  await run(
    `INSERT INTO profile
       (id, user_id, nickname, gender, birth_year, height_cm, unit, goal, weekly_goal_days,
        avatar_emoji, updated_at, deleted_at, dirty)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       nickname = excluded.nickname,
       gender = excluded.gender,
       birth_year = excluded.birth_year,
       height_cm = excluded.height_cm,
       unit = excluded.unit,
       goal = excluded.goal,
       weekly_goal_days = excluded.weekly_goal_days,
       avatar_emoji = excluded.avatar_emoji,
       updated_at = excluded.updated_at,
       deleted_at = excluded.deleted_at,
       dirty = excluded.dirty`,
    [
      profile.id,
      profile.userId,
      profile.nickname,
      profile.gender,
      profile.birthYear,
      profile.heightCm,
      profile.unit,
      profile.goal,
      profile.weeklyGoalDays,
      profile.avatarEmoji,
      profile.updatedAt,
      profile.deletedAt,
      fromBool(profile.dirty),
    ],
  );
}
