/**
 * 쇠질 마스터 — 도메인 모델
 *
 * SQLite 컬럼과 1:1 대응한다. SQLite 에는 boolean 이 없으므로 0/1 정수를
 * 저장하지만, repo 계층이 읽을 때 boolean 으로 변환해 준다(아래 타입은 변환 후 형태).
 * 날짜/시간은 전부 epoch milliseconds(number). 순수 날짜는 'YYYY-MM-DD' 문자열.
 */

/** 로그인 전 로컬 데이터에 붙는 소유자 값. 로그인하면 실제 user id 로 승격된다. */
export const LOCAL_USER = 'local';
/** 기본 제공 운동에 붙는 소유자 값. 동기화 대상이 아니다. */
export const GLOBAL_OWNER = 'global';

/** 모든 동기화 대상 테이블이 공유하는 컬럼. */
export type SyncFields = {
  id: string;
  userId: string;
  /** 마지막 수정 시각(epoch ms). 충돌 시 최신 값이 이긴다. */
  updatedAt: number;
  /** 삭제 표식(tombstone). null 이면 살아있음. */
  deletedAt: number | null;
  /** 서버로 밀어야 하는 변경이 있으면 true. */
  dirty: boolean;
};

/* ────────────────────────────── 운동(exercise) ───────────────────────────── */

/** 통계에서 묶어 보여주는 큰 부위. */
export type MuscleGroup =
  | 'chest'
  | 'back'
  | 'shoulder'
  | 'arm'
  | 'leg'
  | 'core'
  | 'cardio'
  | 'etc';

/** 세부 부위. 부위별 볼륨 계산의 최소 단위. */
export type BodyPart =
  | 'chest'
  | 'upperChest'
  | 'lat'
  | 'midBack'
  | 'lowerBack'
  | 'trap'
  | 'frontDelt'
  | 'sideDelt'
  | 'rearDelt'
  | 'biceps'
  | 'triceps'
  | 'forearm'
  | 'quad'
  | 'hamstring'
  | 'glute'
  | 'calf'
  | 'adductor'
  | 'abs'
  | 'obliques'
  | 'neck'
  | 'fullBody'
  | 'cardio';

export type Equipment =
  | 'barbell'
  | 'dumbbell'
  | 'machine'
  | 'cable'
  | 'smith'
  | 'bodyweight'
  | 'kettlebell'
  | 'band'
  | 'plate'
  | 'cardioMachine'
  | 'other';

/**
 * 세트에 무엇을 기록하는지. 입력 UI 와 볼륨 계산 방식이 여기서 갈린다.
 * - weightReps: 무게 x 횟수 (기본). 볼륨 = 무게 x 횟수
 * - bodyweightReps: 횟수 중심(+추가 중량 선택). 볼륨 = (체중 x bodyweightFactor + 추가중량) x 횟수
 * - time: 시간만 (플랭크 등)
 * - weightTime: 무게 + 시간 (파머스워크 등)
 * - cardio: 시간 + 거리 + 칼로리
 */
export type TrackType = 'weightReps' | 'bodyweightReps' | 'time' | 'weightTime' | 'cardio';

export type SetType = 'normal' | 'warmup' | 'drop' | 'fail' | 'restPause';

export type Exercise = SyncFields & {
  name: string;
  nameEn: string | null;
  /** 주동근 */
  bodyPart: BodyPart;
  /** 협응근. 볼륨 계산에서 0.5 가중치로 반영한다. */
  secondary: BodyPart[];
  equipment: Equipment;
  trackType: TrackType;
  /** 맨몸 운동에서 실제로 드는 체중 비율(0~1.2). 예: 푸시업 0.64, 턴업 1.0 */
  bodyweightFactor: number | null;
  isCustom: boolean;
  isFavorite: boolean;
  /** 자세 설명/큐. 줄바꿈으로 구분된 여러 줄. */
  instructions: string | null;
  sortOrder: number;
};

/* ────────────────────────────── 루틴(routine) ───────────────────────────── */

export type RoutineFolder = SyncFields & {
  name: string;
  sortOrder: number;
};

export type Routine = SyncFields & {
  folderId: string | null;
  name: string;
  memo: string | null;
  /** 카드 색. ChartSeries 인덱스 또는 hex. */
  color: string | null;
  sortOrder: number;
  lastPerformedAt: number | null;
};

export type RoutineItem = SyncFields & {
  routineId: string;
  exerciseId: string;
  sortOrder: number;
  targetSets: number;
  /** '8', '8-12', 'AMRAP' 등 자유 입력 */
  targetReps: string | null;
  targetWeight: number | null;
  restSec: number;
  memo: string | null;
  /** 같은 값이면 슈퍼세트로 묶인다. null 이면 단독. */
  supersetGroup: number | null;
};

/* ────────────────────────────── 세션(session) ───────────────────────────── */

export type SessionStatus = 'active' | 'done';

export type Session = SyncFields & {
  routineId: string | null;
  name: string;
  startedAt: number;
  endedAt: number | null;
  /** 실제 운동 시간(초). 일시정지 구간 제외. */
  durationSec: number;
  memo: string | null;
  /** 1(최악) ~ 5(최고) */
  feeling: number | null;
  /** 그날의 체중(kg). 맨몸 볼륨 계산에 쓴다. */
  bodyWeight: number | null;
  /** 캐시된 집계값. 세트 변경 시 repo 가 다시 계산한다. */
  totalVolume: number;
  totalSets: number;
  totalReps: number;
  status: SessionStatus;
};

export type SessionExercise = SyncFields & {
  sessionId: string;
  exerciseId: string;
  sortOrder: number;
  memo: string | null;
  restSec: number;
  supersetGroup: number | null;
};

export type SessionSet = SyncFields & {
  sessionExerciseId: string;
  setNo: number;
  setType: SetType;
  weight: number | null;
  reps: number | null;
  durationSec: number | null;
  distanceM: number | null;
  kcal: number | null;
  /** 자각 강도 6~10 (RPE). null 허용. */
  rpe: number | null;
  done: boolean;
  completedAt: number | null;
};

/* ───────────────────────────── 신체 기록(body) ──────────────────────────── */

export type BodyLog = SyncFields & {
  /** 'YYYY-MM-DD' */
  date: string;
  weight: number | null;
  bodyFat: number | null;
  muscleMass: number | null;
  memo: string | null;
};

/* ─────────────────────────────── 프로필 ─────────────────────────────────── */

export type Unit = 'kg' | 'lb';
export type Gender = 'male' | 'female' | 'other';

export type Profile = SyncFields & {
  nickname: string;
  gender: Gender | null;
  birthYear: number | null;
  heightCm: number | null;
  unit: Unit;
  /** '근력' | '벌크업' | '다이어트' | '유지' 등 자유 문자열 */
  goal: string | null;
  /** 주당 목표 운동 일수 */
  weeklyGoalDays: number;
  avatarEmoji: string | null;
};

/* ─────────────────────── 조회용 조합 타입(read models) ───────────────────── */

/** 세션 진행/조회 화면에서 쓰는, 운동+세트가 붙은 형태. */
export type SessionExerciseDetail = SessionExercise & {
  exercise: Exercise;
  sets: SessionSet[];
};

export type SessionDetail = Session & {
  exercises: SessionExerciseDetail[];
};

export type RoutineItemDetail = RoutineItem & {
  exercise: Exercise;
};

export type RoutineDetail = Routine & {
  items: RoutineItemDetail[];
};

/** 운동 하나의 개인 최고 기록. */
export type ExercisePR = {
  exerciseId: string;
  /** 최고 중량(kg) */
  maxWeight: number | null;
  maxWeightReps: number | null;
  maxWeightAt: number | null;
  /** 추정 1RM 최고값(kg) */
  best1RM: number | null;
  best1RMAt: number | null;
  /** 한 세션에서의 최고 볼륨 */
  maxSessionVolume: number | null;
  /** 단일 세트 최고 볼륨 */
  maxSetVolume: number | null;
  /** 최다 횟수(무게 무관) */
  maxReps: number | null;
  totalSessions: number;
  lastPerformedAt: number | null;
};

/** 통계 화면의 기간 단위. */
export type Period = 'week' | 'month' | 'year' | 'all';

export type VolumePoint = {
  /** 구간 시작 (epoch ms) */
  t: number;
  /** 라벨 ('8/20', '8월', '2026') */
  label: string;
  volume: number;
  sets: number;
  sessions: number;
  durationSec: number;
};

export type GroupVolume = {
  group: MuscleGroup;
  volume: number;
  sets: number;
  ratio: number;
};

export type CalendarDay = {
  /** 'YYYY-MM-DD' */
  date: string;
  sessionCount: number;
  volume: number;
  durationSec: number;
  /** 그날 운동한 부위(중복 제거) */
  groups: MuscleGroup[];
};

/** 홈 화면 상단 요약. */
export type HomeSummary = {
  streakDays: number;
  thisWeekSessions: number;
  weeklyGoalDays: number;
  thisWeekVolume: number;
  lastWeekVolume: number;
  totalSessions: number;
  totalVolume: number;
  totalDurationSec: number;
  latestBodyWeight: number | null;
};
