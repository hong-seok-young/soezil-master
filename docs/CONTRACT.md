# API 계약 (레이어 간 약속)

이 문서에 적힌 **export 이름과 시그니처는 고정**이다. 각 파일 담당자는 이 목록을 그대로 구현하고,
필요하면 추가 export 를 더할 수 있으나 여기 있는 것을 바꾸거나 빼면 다른 파일이 깨진다.

공통 규칙

- 모든 repo 함수는 `async` 이고 tombstone(`deleted_at IS NULL`) 행만 반환한다.
- 쓰기 함수는 `updated_at = Date.now()`, `dirty = 1` 을 반드시 세팅한다 (`buildUpdate` 헬퍼가 처리).
- repo 함수는 `userId` 인자를 받지 않는다. 각 repo 가 `currentUserId()` (`@/db/repo/user`) 로 알아서 채운다.
- SQLite 컬럼은 snake_case, 모델 필드는 camelCase. 변환은 각 repo 안의 `mapRow` 가 담당한다.

---

## `@/db/repo/user`

```ts
/** 현재 데이터 소유자. 로그인 전엔 'local'. */
export function currentUserId(): string;
/** 로그인/로그아웃 시 sync 계층이 호출한다. kv 에 저장해 재시작 후에도 유지된다. */
export function setCurrentUserId(id: string): void;
/** 'local' 로 쌓인 행을 실제 user id 로 승격시키고 전부 dirty 로 만든다. 옮긴 행 수를 반환. */
export async function claimLocalRows(userId: string): Promise<number>;
```

## `@/data/exercises.seed`

```ts
import type { BodyPart, Equipment, TrackType } from '@/types/models';

export type ExerciseSeed = {
  /** seedId() 에 넣을 안정적인 슬러그. 예: 'barbell-bench-press' */
  slug: string;
  name: string; // 한국어 이름 (예: '바벨 벤치프레스')
  nameEn: string; // 영어 이름 (검색용)
  bodyPart: BodyPart;
  secondary: BodyPart[];
  equipment: Equipment;
  trackType: TrackType;
  bodyweightFactor?: number; // trackType 이 'bodyweightReps' 일 때만
  instructions?: string; // 2~4줄, 줄바꿈(\n) 구분
};

export const EXERCISE_SEEDS: ExerciseSeed[];
```

## `@/db/seed`

```ts
/** 기본 운동을 upsert 한다. 이미 있으면 이름/부위만 갱신하고 즐겨찾기는 보존한다. */
export async function seedExercises(): Promise<void>;
/** 첫 실행일 때 예시 루틴 3개(가슴+삼두 / 등+이두 / 하체+어깨)를 만든다. 루틴이 이미 있으면 아무것도 안 한다. */
export async function seedStarterRoutines(): Promise<void>;
```

## `@/db/repo/exercises`

```ts
import type {
  BodyPart, Equipment, Exercise, ExercisePR, MuscleGroup, SetType, TrackType,
} from '@/types/models';

export type ExerciseFilter = {
  query?: string; // 이름(한/영) 부분 일치
  group?: MuscleGroup | null; // 큰 부위
  equipment?: Equipment | null;
  favoriteOnly?: boolean;
  customOnly?: boolean;
};

export async function listExercises(filter?: ExerciseFilter): Promise<Exercise[]>;
export async function getExercise(id: string): Promise<Exercise | null>;
export async function getExercises(ids: string[]): Promise<Exercise[]>;
export async function createExercise(input: {
  name: string;
  nameEn?: string | null;
  bodyPart: BodyPart;
  secondary?: BodyPart[];
  equipment: Equipment;
  trackType: TrackType;
  bodyweightFactor?: number | null;
  instructions?: string | null;
}): Promise<Exercise>;
export async function updateExercise(id: string, patch: Partial<Exercise>): Promise<void>;
export async function toggleFavorite(id: string): Promise<void>;
export async function deleteExercise(id: string): Promise<void>;
/** 최근에 실제로 수행한 운동 순. 운동 선택 화면 상단 '최근' 섹션용. */
export async function listRecentExercises(limit?: number): Promise<Exercise[]>;
/** 운동별 개인 기록. 기록이 없으면 모든 값이 null 인 객체를 반환한다. */
export async function getExercisePR(exerciseId: string): Promise<ExercisePR>;

export type ExerciseHistoryEntry = {
  sessionId: string;
  startedAt: number;
  sessionName: string;
  sets: {
    setNo: number;
    setType: SetType;
    weight: number | null;
    reps: number | null;
    durationSec: number | null;
    rpe: number | null;
  }[];
  volume: number;
  best1RM: number | null;
  topWeight: number | null;
};
/** 운동 상세 화면의 세션별 이력. 최신순. */
export async function listExerciseHistory(
  exerciseId: string,
  limit?: number,
): Promise<ExerciseHistoryEntry[]>;
/** 1RM 추이 그래프용. 세션 단위 최고 추정 1RM. 오래된 것부터. */
export async function listExercise1RMTrend(exerciseId: string): Promise<{ t: number; value: number }[]>;
```

## `@/db/repo/profile`

```ts
import type { Profile, Unit } from '@/types/models';

/** 없으면 기본값으로 만들어서 반환한다(절대 null 을 주지 않는다). */
export async function getProfile(): Promise<Profile>;
export async function updateProfile(patch: Partial<Profile>): Promise<Profile>;
export async function getUnit(): Promise<Unit>;
```

## `@/db/repo/routines`

```ts
import type { MuscleGroup, Routine, RoutineDetail, RoutineFolder, RoutineItem } from '@/types/models';

export type RoutineListItem = Routine & { itemCount: number; groups: MuscleGroup[] };

export async function listFolders(): Promise<RoutineFolder[]>;
export async function createFolder(name: string): Promise<RoutineFolder>;
export async function renameFolder(id: string, name: string): Promise<void>;
/** 폴더만 지우고 안의 루틴은 미분류로 옮긴다. */
export async function deleteFolder(id: string): Promise<void>;

/** 폴더별로 묶어 반환. folder 가 null 인 그룹(미분류)이 마지막. */
export async function listRoutinesGrouped(): Promise<
  { folder: RoutineFolder | null; routines: RoutineListItem[] }[]
>;
export async function listRoutines(): Promise<RoutineListItem[]>;
export async function getRoutineDetail(id: string): Promise<RoutineDetail | null>;
export async function createRoutine(input: {
  name: string;
  folderId?: string | null;
  memo?: string | null;
  color?: string | null;
}): Promise<Routine>;
export async function updateRoutine(id: string, patch: Partial<Routine>): Promise<void>;
export async function deleteRoutine(id: string): Promise<void>;
export async function duplicateRoutine(id: string): Promise<Routine>;
export async function reorderRoutines(orderedIds: string[]): Promise<void>;

export async function addRoutineItem(routineId: string, exerciseId: string): Promise<RoutineItem>;
export async function addRoutineItems(routineId: string, exerciseIds: string[]): Promise<void>;
export async function updateRoutineItem(id: string, patch: Partial<RoutineItem>): Promise<void>;
export async function removeRoutineItem(id: string): Promise<void>;
export async function reorderRoutineItems(routineId: string, orderedIds: string[]): Promise<void>;
/** 완료된 세션을 그대로 루틴으로 저장. */
export async function routineFromSession(sessionId: string, name: string): Promise<Routine>;
```

## `@/db/repo/sessions`

```ts
import type {
  MuscleGroup, Session, SessionDetail, SessionExercise, SessionSet,
} from '@/types/models';

export type SessionListItem = Session & { exerciseCount: number; groups: MuscleGroup[] };

/** 진행 중(status 가 'active') 세션. 앱 재시작 후 복구용. */
export async function getActiveSession(): Promise<SessionDetail | null>;
/** 루틴에서 시작하면 루틴 항목이 세트 템플릿(targetSets 개의 미완료 세트)까지 채워진 상태로 복제된다. */
export async function startSession(input: {
  routineId?: string | null;
  name?: string;
}): Promise<SessionDetail>;
export async function getSessionDetail(id: string): Promise<SessionDetail | null>;
export async function updateSession(id: string, patch: Partial<Session>): Promise<void>;
/** 완료 처리: endedAt/durationSec/집계값 확정, status 를 'done' 으로, 루틴 lastPerformedAt 갱신. */
export async function finishSession(
  id: string,
  input?: {
    memo?: string | null;
    feeling?: number | null;
    bodyWeight?: number | null;
    durationSec?: number;
  },
): Promise<Session>;
/** 진행 중 세션을 통째로 버린다(하드 삭제, 동기화 대상 아님). */
export async function discardSession(id: string): Promise<void>;
/** 완료된 세션 삭제(tombstone). */
export async function deleteSession(id: string): Promise<void>;

/** 반환값은 새로 만든 session_exercise 의 id. */
export async function addSessionExercise(sessionId: string, exerciseId: string): Promise<string>;
export async function addSessionExercises(sessionId: string, exerciseIds: string[]): Promise<void>;
export async function removeSessionExercise(id: string): Promise<void>;
export async function updateSessionExercise(id: string, patch: Partial<SessionExercise>): Promise<void>;
export async function reorderSessionExercises(sessionId: string, orderedIds: string[]): Promise<void>;
/** 마지막 세트를 복제해서 새 세트를 붙인다(무게/횟수 승계). */
export async function addSet(sessionExerciseId: string, init?: Partial<SessionSet>): Promise<SessionSet>;
export async function updateSet(id: string, patch: Partial<SessionSet>): Promise<void>;
/** done 토글 + completedAt 세팅 + 세션 집계 재계산. */
export async function toggleSetDone(id: string, done: boolean): Promise<void>;
export async function removeSet(id: string): Promise<void>;
/** 세션의 total_volume/total_sets/total_reps 를 다시 계산해 저장. */
export async function recalcSession(sessionId: string): Promise<void>;

export async function listSessions(opts?: { limit?: number; offset?: number }): Promise<SessionListItem[]>;
export async function listSessionsInRange(startMs: number, endMs: number): Promise<SessionListItem[]>;
/** 같은 운동의 직전 수행 기록. 진행 화면에서 '이전 기록' 비교에 쓴다. */
export async function getPreviousPerformance(
  exerciseId: string,
  beforeSessionId: string,
): Promise<{ sessionId: string; startedAt: number; sets: SessionSet[] } | null>;
```

## `@/db/repo/stats`

```ts
import type { CalendarDay, GroupVolume, HomeSummary, Period, VolumePoint } from '@/types/models';

export async function getHomeSummary(): Promise<HomeSummary>;
/** 기간별 볼륨 추이. week=일별 7칸, month=일별, year=월별 12칸, all=월별 전체. */
export async function getVolumeTrend(period: Period, anchor?: number): Promise<VolumePoint[]>;
export async function getGroupVolume(startMs: number, endMs: number): Promise<GroupVolume[]>;
/** 달력 화면용. 주어진 구간의 날짜별 요약(운동한 날만). */
export async function getCalendarDays(startMs: number, endMs: number): Promise<CalendarDay[]>;
/** 요일별 운동 횟수. 인덱스 0 = 월요일. */
export async function getWeekdayFrequency(): Promise<number[]>;

export type PRRecord = {
  exerciseId: string;
  exerciseName: string;
  kind: 'weight' | '1rm' | 'volume' | 'reps';
  value: number;
  at: number;
};
/** 최근에 깨진 개인 기록 순. */
export async function listRecentPRs(limit?: number): Promise<PRRecord[]>;
/** 총합 카드용. */
export async function getLifetimeTotals(): Promise<{
  sessions: number;
  volume: number;
  sets: number;
  reps: number;
  durationSec: number;
  firstSessionAt: number | null;
}>;
/** 가장 많이 한 운동 순위. */
export async function listTopExercises(limit?: number): Promise<
  { exerciseId: string; exerciseName: string; sessions: number; volume: number; sets: number }[]
>;
```

## `@/db/repo/body`

```ts
import type { BodyLog } from '@/types/models';

export async function listBodyLogs(limit?: number): Promise<BodyLog[]>;
export async function getBodyLog(date: string): Promise<BodyLog | null>;
/** 같은 날짜면 덮어쓴다(unique index (user_id, date)). */
export async function upsertBodyLog(input: {
  date: string;
  weight?: number | null;
  bodyFat?: number | null;
  muscleMass?: number | null;
  memo?: string | null;
}): Promise<BodyLog>;
export async function deleteBodyLog(id: string): Promise<void>;
/** 가장 최근 체중(kg). 맨몸 볼륨 계산 기본값. */
export async function getLatestBodyWeight(): Promise<number | null>;
/** 체중 추이 그래프용. 오래된 것부터. */
export async function getWeightTrend(days?: number): Promise<{ t: number; value: number }[]>;
```

## `@/components/ui` (프리미티브)

컴포넌트마다 개별 파일 + `src/components/ui/index.ts` 에서 재export. 아이콘 이름은
`@expo/vector-icons` 의 `Ionicons.glyphMap` 키를 쓴다.

```ts
// text.tsx
export type TextVariant =
  | 'hero' | 'display' | 'title1' | 'title2' | 'title3'
  | 'headline' | 'body' | 'footnote' | 'caption' | 'micro';
export function Text(props: RNTextProps & {
  variant?: TextVariant;
  weight?: 'regular' | 'medium' | 'semibold' | 'bold' | 'heavy';
  color?: 'text' | 'textDim' | 'textFaint' | 'primary' | 'success' | 'danger' | 'warn' | 'onPrimary';
  /** 숫자 정렬(tabular-nums). 무게/횟수엔 항상 켠다. */
  tabular?: boolean;
  center?: boolean;
}): React.ReactElement;

// screen.tsx — 세이프에어리어 + 배경 + 최대폭 래퍼
export function Screen(props: {
  children: React.ReactNode;
  scroll?: boolean;
  edges?: ('top' | 'bottom')[];
  refreshing?: boolean;
  onRefresh?: () => void;
  contentStyle?: StyleProp<ViewStyle>;
  /** 하단에 고정되는 영역(버튼 바 등) */
  footer?: React.ReactNode;
  /** 커스텀 탭바 높이만큼 하단 여백을 준다. 탭 화면에서 true. */
  tabBarPadding?: boolean;
}): React.ReactElement;

// header.tsx — 커스텀 상단바
export function Header(props: {
  title?: string; subtitle?: string; back?: boolean; onBack?: () => void;
  right?: React.ReactNode; large?: boolean;
}): React.ReactElement;

// button.tsx
export function Button(props: {
  label: string; onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
  size?: 'sm' | 'md' | 'lg';
  icon?: string; disabled?: boolean; loading?: boolean; full?: boolean;
  style?: StyleProp<ViewStyle>;
}): React.ReactElement;
export function IconButton(props: {
  icon: string; onPress: () => void; size?: number; color?: string;
  variant?: 'plain' | 'filled' | 'tinted'; disabled?: boolean;
}): React.ReactElement;

// card.tsx
export function Card(props: {
  children: React.ReactNode; onPress?: () => void; padded?: boolean;
  style?: StyleProp<ViewStyle>; tone?: 'surface' | 'alt';
}): React.ReactElement;
export function CardRow(props: {
  icon?: string; title: string; subtitle?: string; value?: string;
  onPress?: () => void; right?: React.ReactNode; destructive?: boolean;
}): React.ReactElement;

// stat.tsx
export function StatTile(props: {
  label: string; value: string; unit?: string;
  delta?: { text: string; sign: -1 | 0 | 1 };
  icon?: string; onPress?: () => void;
}): React.ReactElement;

// input.tsx
export function TextField(props: {
  value: string; onChangeText: (v: string) => void;
  label?: string; placeholder?: string; keyboardType?: KeyboardTypeOptions;
  multiline?: boolean; suffix?: string; autoFocus?: boolean; maxLength?: number;
  align?: 'left' | 'center' | 'right';
}): React.ReactElement;
/** 숫자 전용. 소수점 허용, 빈 값은 null. */
export function NumberField(props: {
  value: number | null; onChange: (v: number | null) => void;
  placeholder?: string; suffix?: string; step?: number; showStepper?: boolean;
  align?: 'left' | 'center' | 'right'; maxLength?: number;
  style?: StyleProp<ViewStyle>;
}): React.ReactElement;

// chip.tsx
export function Chip(props: {
  label: string; selected?: boolean; onPress?: () => void;
  icon?: string; tone?: 'default' | 'primary' | 'muted';
}): React.ReactElement;
export function ChipRow(props: { children: React.ReactNode }): React.ReactElement;

// sheet.tsx — 하단 모달 시트
export function Sheet(props: {
  visible: boolean; onClose: () => void; title?: string;
  children: React.ReactNode; height?: number | 'auto';
}): React.ReactElement;

// empty.tsx
export function EmptyState(props: {
  icon?: string; title: string; description?: string;
  actionLabel?: string; onAction?: () => void;
}): React.ReactElement;

// badge.tsx
export function Badge(props: {
  label: string;
  tone?: 'primary' | 'success' | 'warn' | 'danger' | 'info' | 'muted';
  small?: boolean;
}): React.ReactElement;

// progress.tsx
export function ProgressBar(props: {
  value: number; max?: number; height?: number; color?: string; track?: string;
}): React.ReactElement;
export function RingProgress(props: {
  value: number; max?: number; size?: number; thickness?: number;
  color?: string; children?: React.ReactNode;
}): React.ReactElement;

// divider.tsx
export function Divider(props?: { inset?: number }): React.ReactElement;

// section.tsx
export function Section(props: {
  title: string; action?: { label: string; onPress: () => void };
  children: React.ReactNode; dense?: boolean;
}): React.ReactElement;

// toast.tsx — ToastProvider 는 루트에 한 번, useToast() 로 호출
export function ToastProvider(props: { children: React.ReactNode }): React.ReactElement;
export function useToast(): (message: string, tone?: 'default' | 'success' | 'danger') => void;

// confirm.tsx — Alert 대신 쓰는 Promise 기반 확인 다이얼로그
export function ConfirmProvider(props: { children: React.ReactNode }): React.ReactElement;
export function useConfirm(): (opts: {
  title: string; message?: string; confirmLabel?: string; destructive?: boolean;
}) => Promise<boolean>;
```

## `@/components/charts`

전부 `react-native-svg` 로 직접 그린다. 외부 차트 라이브러리 금지. 각 차트는 `width` 를 안 받고
`onLayout` 으로 부모 폭을 측정해 채운다(측정 전에는 렌더하지 않음).

```ts
// bar-chart.tsx — 볼륨 추이
export function BarChart(props: {
  data: { label: string; value: number }[];
  height?: number; color?: string; highlightLast?: boolean;
  valueFormatter?: (v: number) => string;
  onSelect?: (index: number) => void; selectedIndex?: number | null;
}): React.ReactElement;

// line-chart.tsx — 1RM/체중 추이
export function LineChart(props: {
  data: { t: number; value: number }[];
  height?: number; color?: string; area?: boolean;
  valueFormatter?: (v: number) => string;
}): React.ReactElement;

// donut-chart.tsx — 부위 비중
export function DonutChart(props: {
  data: { label: string; value: number; color: string }[];
  size?: number; thickness?: number; centerLabel?: string; centerValue?: string;
}): React.ReactElement;

// body-map.tsx — 부위별 볼륨 히트맵(사람 실루엣, 앞/뒤 전환)
export function BodyMap(props: {
  volumeByGroup: Partial<Record<MuscleGroup, number>>; height?: number;
}): React.ReactElement;

// heatmap.tsx — 잔디밭(최근 N주 운동량)
export function ActivityHeatmap(props: {
  days: { date: string; volume: number }[];
  weeks?: number; onSelectDay?: (date: string) => void;
}): React.ReactElement;
```

## `@/lib/supabase` · `@/sync` · `@/store/auth`

```ts
// lib/supabase.ts
/** .env 에 키가 없으면 null. 이 값이 null 이면 앱은 완전 로컬 모드로 동작한다. */
export function getSupabase(): SupabaseClient | null;
export function isCloudConfigured(): boolean;

// sync/engine.ts
export type SyncStatus = 'idle' | 'syncing' | 'error' | 'offline' | 'disabled';
export async function pushChanges(): Promise<{ pushed: number }>;
export async function pullChanges(): Promise<{ pulled: number }>;
export async function fullSync(): Promise<{ pushed: number; pulled: number }>;

// sync/backup.ts — 계정 없이도 쓰는 파일 백업
export async function exportBackup(): Promise<string>; // 저장/공유한 파일 경로
export async function importBackup(): Promise<{ imported: number }>;

// store/auth.ts (zustand)
export type AuthState = {
  userId: string | null;
  email: string | null;
  loading: boolean;
  syncStatus: SyncStatus;
  lastSyncedAt: number | null;
  cloudEnabled: boolean;
  errorMessage: string | null;
  init: () => Promise<void>;
  signUp: (email: string, password: string) => Promise<{ error: string | null }>;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  sync: () => Promise<void>;
};
export const useAuth: UseBoundStore<StoreApi<AuthState>>;
```

## `@/store/session` (진행 중 세션 스토어)

운동 진행 화면은 SQLite 를 직접 읽지 않고 이 스토어를 통해 읽고 쓴다. 스토어가 repo 를 호출하고
결과를 메모리에 캐시한다(입력 지연을 없애기 위해 낙관적 업데이트).

```ts
export type RestTimer = { endsAt: number; totalSec: number; sessionExerciseId: string | null };

export type SessionStoreState = {
  detail: SessionDetail | null;
  loading: boolean;
  /** 경과 시간 표시용. 1초마다 증가. */
  elapsedSec: number;
  paused: boolean;
  rest: RestTimer | null;
  /** 이번 세션에서 새로 깬 기록. 세트 완료 시 채워지고 요약 화면에서 보여준다. */
  newPRs: { exerciseId: string; exerciseName: string; kind: 'weight' | '1rm' | 'volume'; value: number }[];

  load: (sessionId: string) => Promise<void>;
  restore: () => Promise<string | null>; // 진행 중 세션 id
  start: (opts: { routineId?: string | null; name?: string }) => Promise<string>;
  refresh: () => Promise<void>;
  setPaused: (v: boolean) => void;

  addExercises: (exerciseIds: string[]) => Promise<void>;
  removeExercise: (sessionExerciseId: string) => Promise<void>;
  reorderExercises: (orderedIds: string[]) => Promise<void>;
  updateExerciseMemo: (sessionExerciseId: string, memo: string) => Promise<void>;

  addSet: (sessionExerciseId: string) => Promise<void>;
  patchSet: (setId: string, patch: Partial<SessionSet>) => Promise<void>;
  completeSet: (setId: string, done: boolean) => Promise<void>;
  removeSet: (setId: string) => Promise<void>;

  startRest: (sec: number, sessionExerciseId: string | null) => void;
  addRest: (sec: number) => void;
  stopRest: () => void;

  finish: (input: { memo?: string | null; feeling?: number | null; bodyWeight?: number | null }) => Promise<string>;
  discard: () => Promise<void>;
};
export const useSessionStore: UseBoundStore<StoreApi<SessionStoreState>>;
```

## `@/store/settings`

```ts
export type SettingsState = {
  unit: Unit;
  defaultRestSec: number;
  restAutoStart: boolean;
  soundEnabled: boolean;
  hapticsEnabled: boolean;
  keepAwake: boolean;
  plateBarWeight: number;
  hydrate: () => void;
  set: <K extends keyof SettingsState>(key: K, value: SettingsState[K]) => void;
};
export const useSettings: UseBoundStore<StoreApi<SettingsState>>;
```
