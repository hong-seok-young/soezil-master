/**
 * 첫 실행(또는 시드 데이터가 바뀐 실행) 준비 작업.
 *
 * - seedExercises(): 기본 운동 220여 개를 `user_id='global'` 로 upsert 한다. 사용자 데이터가 아니므로
 *   dirty=0 이고 동기화 대상이 아니다. 즐겨찾기(is_favorite)는 사용자 설정이라 절대 덮어쓰지 않는다.
 * - seedStarterRoutines(): 루틴이 하나도 없을 때만 예시 루틴 3개를 만든다.
 *
 * 앱을 열 때마다 220번 upsert 를 돌리면 시작이 느려지므로, 시드 배열의 서명(개수 + 마지막 슬러그)을
 * sync_state 에 남겨 두고 바뀌지 않았으면 건너뛴다.
 */
import { db } from '@/db/client';
import { currentUserId } from '@/db/repo/user';
import { all, first, nowMs, run, tx, type SQLParam } from '@/db/sql';
import { EXERCISE_SEEDS, type ExerciseSeed } from '@/data/exercises.seed';
import { newId, seedId } from '@/lib/id';
import { groupOf } from '@/lib/labels';
import { GLOBAL_OWNER, type BodyPart, type MuscleGroup } from '@/types/models';

const SEED_VERSION_KEY = 'seed.exercises.version';
const STARTER_ROUTINE_KEY = 'seed.routines.done';

/* ─────────────────────────────── 기본 운동 ─────────────────────────────── */

/**
 * is_favorite 은 SET 목록에 넣지 않는다(사용자가 켠 즐겨찾기를 시드가 지우면 안 된다).
 * deleted_at 은 되살린다 — 기본 운동이 어떤 이유로 tombstone 됐다면 다음 시드에서 복구하는 게 맞다.
 */
const UPSERT_EXERCISE = /* sql */ `
INSERT INTO exercises
  (id, user_id, name, name_en, body_part, secondary, equipment, track_type, bodyweight_factor,
   is_custom, is_favorite, instructions, sort_order, updated_at, deleted_at, dirty)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, NULL, 0)
ON CONFLICT(id) DO UPDATE SET
  user_id = excluded.user_id,
  name = excluded.name,
  name_en = excluded.name_en,
  body_part = excluded.body_part,
  secondary = excluded.secondary,
  equipment = excluded.equipment,
  track_type = excluded.track_type,
  bodyweight_factor = excluded.bodyweight_factor,
  is_custom = 0,
  instructions = excluded.instructions,
  sort_order = excluded.sort_order,
  updated_at = excluded.updated_at,
  deleted_at = NULL,
  dirty = 0`;

/**
 * 시드 배열이 바뀌었는지 판단하는 서명.
 *
 * 개수와 마지막 슬러그만 보면 "부위를 잘못 넣었던 걸 고친" 경우처럼 항목 수가 그대로인 수정이
 * 기존 설치에 영원히 반영되지 않는다. 그래서 재시드가 필요한 필드를 훑어 해시한다.
 * 276개 * 한 번뿐이라 비용은 무시할 수 있다(FNV-1a).
 */
function seedSignature(): string {
  let hash = 0x811c9dc5;
  for (const seed of EXERCISE_SEEDS) {
    const key = `${seed.slug}|${seed.name}|${seed.bodyPart}|${seed.secondary.join(',')}|${seed.equipment}|${seed.trackType}|${seed.bodyweightFactor ?? ''}`;
    for (let i = 0; i < key.length; i += 1) {
      hash ^= key.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
  }
  return `${EXERCISE_SEEDS.length}:${(hash >>> 0).toString(16)}`;
}

function seedParams(seed: ExerciseSeed, index: number, now: number): SQLParam[] {
  return [
    seedId(seed.slug),
    GLOBAL_OWNER,
    seed.name,
    seed.nameEn,
    seed.bodyPart,
    JSON.stringify(seed.secondary ?? []),
    seed.equipment,
    seed.trackType,
    // 맨몸 종목만 체중 비율을 갖는다. 비율이 빠져 있으면 체중 전체(1.0)로 본다.
    seed.trackType === 'bodyweightReps' ? (seed.bodyweightFactor ?? 1) : null,
    seed.instructions ?? null,
    index, // 배열 순서가 곧 기본 정렬 순서다.
    now,
  ];
}

/** 기본 운동을 upsert 한다. 이미 있으면 이름/부위만 갱신하고 즐겨찾기는 보존한다. */
export async function seedExercises(): Promise<void> {
  // 시드 파일이 비어 있는 상태에서 아래 정리 단계를 돌리면 기본 운동이 전부 사라진다.
  if (EXERCISE_SEEDS.length === 0) return;

  const signature = seedSignature();
  const saved = await first<{ value: string | null }>(
    'SELECT value FROM sync_state WHERE key = ?',
    [SEED_VERSION_KEY],
  );
  if (saved?.value === signature) return;

  const now = nowMs();
  const database = db();

  await tx(async () => {
    // 220개를 매번 파싱하지 않도록 prepared statement 하나를 재사용한다.
    const statement = await database.prepareAsync(UPSERT_EXERCISE);
    try {
      for (let i = 0; i < EXERCISE_SEEDS.length; i += 1) {
        const seed = EXERCISE_SEEDS[i];
        if (!seed) continue;
        await statement.executeAsync(seedParams(seed, i, now));
      }
    } finally {
      await statement.finalizeAsync();
    }

    // 시드에서 빠진 기본 운동은 목록에서만 감춘다. 과거 기록은 삭제된 운동도 계속 참조하므로
    // 하드 삭제하면 지난 통계가 줄어든다.
    const ids = EXERCISE_SEEDS.map((seed) => seedId(seed.slug));
    await run(
      `UPDATE exercises SET deleted_at = ?, updated_at = ?
       WHERE user_id = ? AND deleted_at IS NULL AND id NOT IN (${ids.map(() => '?').join(', ')})`,
      [now, now, GLOBAL_OWNER, ...ids],
    );

    await run(
      'INSERT INTO sync_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [SEED_VERSION_KEY, signature],
    );
  });
}

/* ────────────────────────────── 예시 루틴 ──────────────────────────────── */

/** 부위별 기본 휴식 시간(초). 루틴 repo 의 기본값과 같은 표를 쓴다. */
const REST_SEC_BY_GROUP: Record<MuscleGroup, number> = {
  leg: 150,
  back: 150,
  chest: 120,
  shoulder: 120,
  arm: 60,
  core: 60,
  cardio: 0,
  etc: 90,
};

type StarterSlot = {
  /** 후보 슬러그. 시드 파일에 실제로 있는 첫 번째 것을 쓴다(슬러그 표기가 달라도 루틴이 비지 않도록). */
  slugs: string[];
  targetSets: number;
  targetReps: string;
  restSec: number;
};

type StarterRoutine = {
  name: string;
  memo: string;
  /** 카드 색. ChartSeries 인덱스를 문자열로 저장한다. */
  color: string;
  slots: StarterSlot[];
  /** 후보 슬러그를 못 찾았을 때 이 부위에서 채운다. */
  fillParts: BodyPart[];
};

/** 5개 미만이면 루틴이라기엔 빈약하고, 7개를 넘으면 초보자에게 너무 길다. */
const MIN_ITEMS = 5;
const FILL_TARGET = 6;
const MAX_ITEMS = 7;

const STARTERS: StarterRoutine[] = [
  {
    name: '가슴 + 삼두',
    memo: '밀기 위주 루틴. 벤치프레스로 시작해 삼두로 마무리합니다.',
    color: '0',
    fillParts: ['chest', 'upperChest', 'triceps'],
    slots: [
      {
        slugs: ['barbell-bench-press', 'bench-press', 'flat-barbell-bench-press'],
        targetSets: 4,
        targetReps: '8-10',
        restSec: 150,
      },
      {
        slugs: ['incline-dumbbell-press', 'incline-dumbbell-bench-press', 'dumbbell-incline-press'],
        targetSets: 3,
        targetReps: '10-12',
        restSec: 120,
      },
      {
        slugs: ['machine-chest-press', 'chest-press-machine', 'chest-press'],
        targetSets: 3,
        targetReps: '10-12',
        restSec: 90,
      },
      {
        slugs: ['cable-crossover', 'cable-fly', 'pec-deck-fly', 'dumbbell-fly'],
        targetSets: 3,
        targetReps: '12-15',
        restSec: 90,
      },
      {
        slugs: ['cable-triceps-pushdown', 'triceps-pushdown', 'cable-pushdown'],
        targetSets: 3,
        targetReps: '12-15',
        restSec: 60,
      },
      {
        slugs: [
          'overhead-triceps-extension',
          'dumbbell-overhead-triceps-extension',
          'lying-triceps-extension',
          'skull-crusher',
        ],
        targetSets: 3,
        targetReps: '10-12',
        restSec: 60,
      },
    ],
  },
  {
    name: '등 + 이두',
    memo: '당기기 위주 루틴. 데드리프트 후 광배와 이두를 채웁니다.',
    color: '1',
    fillParts: ['lat', 'midBack', 'trap', 'lowerBack', 'biceps', 'forearm'],
    slots: [
      {
        slugs: ['deadlift', 'barbell-deadlift', 'conventional-deadlift'],
        targetSets: 4,
        targetReps: '5-8',
        restSec: 180,
      },
      {
        slugs: ['lat-pulldown', 'cable-lat-pulldown', 'pull-up'],
        targetSets: 4,
        targetReps: '10-12',
        restSec: 120,
      },
      {
        slugs: ['barbell-row', 'bent-over-barbell-row', 'barbell-bent-over-row'],
        targetSets: 3,
        targetReps: '8-10',
        restSec: 120,
      },
      {
        slugs: ['seated-cable-row', 'cable-seated-row', 'seated-row'],
        targetSets: 3,
        targetReps: '10-12',
        restSec: 90,
      },
      {
        slugs: ['barbell-curl', 'barbell-biceps-curl', 'ez-bar-curl'],
        targetSets: 3,
        targetReps: '10-12',
        restSec: 60,
      },
      {
        slugs: ['dumbbell-curl', 'dumbbell-biceps-curl', 'hammer-curl'],
        targetSets: 3,
        targetReps: '12-15',
        restSec: 60,
      },
    ],
  },
  {
    name: '하체 + 어깨',
    memo: '스쿼트로 하체를 털고 어깨로 마무리하는 루틴.',
    color: '2',
    fillParts: [
      'quad',
      'hamstring',
      'glute',
      'calf',
      'adductor',
      'frontDelt',
      'sideDelt',
      'rearDelt',
    ],
    slots: [
      {
        slugs: ['barbell-squat', 'barbell-back-squat', 'back-squat', 'squat'],
        targetSets: 4,
        targetReps: '8-10',
        restSec: 180,
      },
      {
        slugs: ['leg-press', 'machine-leg-press'],
        targetSets: 3,
        targetReps: '10-12',
        restSec: 150,
      },
      {
        slugs: ['romanian-deadlift', 'barbell-romanian-deadlift', 'stiff-leg-deadlift'],
        targetSets: 3,
        targetReps: '10-12',
        restSec: 120,
      },
      {
        slugs: ['leg-extension', 'machine-leg-extension', 'leg-curl'],
        targetSets: 3,
        targetReps: '12-15',
        restSec: 90,
      },
      {
        slugs: [
          'overhead-press',
          'barbell-overhead-press',
          'military-press',
          'dumbbell-shoulder-press',
        ],
        targetSets: 3,
        targetReps: '8-10',
        restSec: 120,
      },
      {
        slugs: ['lateral-raise', 'dumbbell-lateral-raise', 'side-lateral-raise'],
        targetSets: 3,
        targetReps: '12-15',
        restSec: 60,
      },
      {
        slugs: ['standing-calf-raise', 'calf-raise', 'machine-calf-raise'],
        targetSets: 3,
        targetReps: '15-20',
        restSec: 60,
      },
    ],
  },
];

type PlannedItem = {
  exerciseId: string;
  targetSets: number;
  targetReps: string;
  restSec: number;
};

/**
 * 루틴 하나에 넣을 종목을 정한다.
 * 1) 후보 슬러그 중 시드에 실제로 있는 것을 순서대로 담는다.
 * 2) 그래도 부족하면 해당 부위의 시드 운동으로 채운다(슬러그 표기가 바뀌어도 빈 루틴이 되지 않게).
 */
function planItems(routine: StarterRoutine, bySlug: Map<string, ExerciseSeed>): PlannedItem[] {
  const used = new Set<string>();
  const items: PlannedItem[] = [];

  for (const slot of routine.slots) {
    if (items.length >= MAX_ITEMS) break;
    const slug = slot.slugs.find((candidate) => bySlug.has(candidate) && !used.has(candidate));
    if (slug === undefined) continue;
    used.add(slug);
    items.push({
      exerciseId: seedId(slug),
      targetSets: slot.targetSets,
      targetReps: slot.targetReps,
      restSec: slot.restSec,
    });
  }

  if (items.length >= MIN_ITEMS) return items;

  const parts = new Set<BodyPart>(routine.fillParts);
  for (const seed of EXERCISE_SEEDS) {
    if (items.length >= FILL_TARGET) break;
    if (used.has(seed.slug) || !parts.has(seed.bodyPart)) continue;
    used.add(seed.slug);
    items.push({
      exerciseId: seedId(seed.slug),
      targetSets: 3,
      targetReps: '10',
      restSec: REST_SEC_BY_GROUP[groupOf(seed.bodyPart)],
    });
  }
  return items;
}

/** 첫 실행일 때 예시 루틴 3개(가슴+삼두 / 등+이두 / 하체+어깨)를 만든다. 루틴이 이미 있으면 아무것도 안 한다. */
export async function seedStarterRoutines(): Promise<void> {
  if (EXERCISE_SEEDS.length === 0) return;

  const userId = currentUserId();

  // 한 번 만들었으면 다시 만들지 않는다. 사용자가 예시 루틴을 지운 뒤 앱을 다시 열었을 때
  // 되살아나면 안 되므로, tombstone 된 루틴이 남아 있어도 '이미 있음'으로 본다.
  const done = await first<{ value: string | null }>('SELECT value FROM sync_state WHERE key = ?', [
    STARTER_ROUTINE_KEY,
  ]);
  if (done?.value === '1') return;

  const existing = await first<{ one: number }>(
    'SELECT 1 AS one FROM routines WHERE user_id = ? LIMIT 1',
    [userId],
  );
  if (existing) {
    await markStarterDone();
    return;
  }

  const bySlug = new Map(EXERCISE_SEEDS.map((seed) => [seed.slug, seed]));
  const planned = STARTERS.map((routine) => ({ routine, items: planItems(routine, bySlug) }));

  // 시드 upsert 가 실패했거나 슬러그가 전부 바뀐 경우를 대비해 실제 존재하는 운동만 남긴다.
  const wanted = [...new Set(planned.flatMap((entry) => entry.items.map((i) => i.exerciseId)))];
  if (wanted.length === 0) return;

  const rows = await all<{ id: string }>(
    `SELECT id FROM exercises WHERE deleted_at IS NULL AND id IN (${wanted.map(() => '?').join(', ')})`,
    wanted,
  );
  const available = new Set(rows.map((row) => row.id));

  const now = nowMs();
  const insertable = planned
    .map((entry) => ({
      routine: entry.routine,
      items: entry.items.filter((item) => available.has(item.exerciseId)),
    }))
    .filter((entry) => entry.items.length > 0);
  if (insertable.length === 0) return;

  await tx(async () => {
    for (let index = 0; index < insertable.length; index += 1) {
      const entry = insertable[index];
      if (!entry) continue;
      const routineId = newId();

      await run(
        `INSERT INTO routines
           (id, user_id, folder_id, name, memo, color, sort_order, last_performed_at,
            updated_at, deleted_at, dirty)
         VALUES (?, ?, NULL, ?, ?, ?, ?, NULL, ?, NULL, 1)`,
        [routineId, userId, entry.routine.name, entry.routine.memo, entry.routine.color, index, now],
      );

      for (let order = 0; order < entry.items.length; order += 1) {
        const item = entry.items[order];
        if (!item) continue;
        await run(
          `INSERT INTO routine_items
             (id, user_id, routine_id, exercise_id, sort_order, target_sets, target_reps,
              target_weight, rest_sec, memo, superset_group, updated_at, deleted_at, dirty)
           VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, NULL, ?, NULL, 1)`,
          [
            newId(),
            userId,
            routineId,
            item.exerciseId,
            order,
            item.targetSets,
            item.targetReps,
            item.restSec,
            now,
          ],
        );
      }
    }

    await run(
      'INSERT INTO sync_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [STARTER_ROUTINE_KEY, '1'],
    );
  });
}

async function markStarterDone(): Promise<void> {
  await run(
    'INSERT INTO sync_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [STARTER_ROUTINE_KEY, '1'],
  );
}
