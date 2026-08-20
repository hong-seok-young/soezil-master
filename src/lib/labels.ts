/**
 * 화면에 뿌리는 한글 라벨과, 세부 부위 → 큰 부위 매핑.
 * 통계/차트/필터가 전부 이 파일을 기준으로 삼는다.
 */
import type { BodyPart, Equipment, MuscleGroup, SetType, TrackType, Unit } from '@/types/models';

export const BODY_PART_LABEL: Record<BodyPart, string> = {
  chest: '가슴',
  upperChest: '윗가슴',
  lat: '광배',
  midBack: '등 중앙',
  lowerBack: '허리',
  trap: '승모',
  frontDelt: '전면 삼각',
  sideDelt: '측면 삼각',
  rearDelt: '후면 삼각',
  biceps: '이두',
  triceps: '삼두',
  forearm: '전완',
  quad: '대퇴사두',
  hamstring: '햄스트링',
  glute: '둔근',
  calf: '종아리',
  adductor: '내전근',
  abs: '복근',
  obliques: '복사근',
  neck: '목',
  fullBody: '전신',
  cardio: '유산소',
};

export const MUSCLE_GROUP_LABEL: Record<MuscleGroup, string> = {
  chest: '가슴',
  back: '등',
  shoulder: '어깨',
  arm: '팔',
  leg: '하체',
  core: '코어',
  cardio: '유산소',
  etc: '기타',
};

/** 통계 화면에서 항상 이 순서로 보여준다. */
export const MUSCLE_GROUP_ORDER: MuscleGroup[] = [
  'chest',
  'back',
  'shoulder',
  'arm',
  'leg',
  'core',
  'cardio',
  'etc',
];

const PART_TO_GROUP: Record<BodyPart, MuscleGroup> = {
  chest: 'chest',
  upperChest: 'chest',
  lat: 'back',
  midBack: 'back',
  lowerBack: 'back',
  trap: 'back',
  frontDelt: 'shoulder',
  sideDelt: 'shoulder',
  rearDelt: 'shoulder',
  biceps: 'arm',
  triceps: 'arm',
  forearm: 'arm',
  quad: 'leg',
  hamstring: 'leg',
  glute: 'leg',
  calf: 'leg',
  adductor: 'leg',
  abs: 'core',
  obliques: 'core',
  neck: 'etc',
  fullBody: 'etc',
  cardio: 'cardio',
};

export function groupOf(part: BodyPart): MuscleGroup {
  return PART_TO_GROUP[part] ?? 'etc';
}

export const EQUIPMENT_LABEL: Record<Equipment, string> = {
  barbell: '바벨',
  dumbbell: '덤벨',
  machine: '머신',
  cable: '케이블',
  smith: '스미스',
  bodyweight: '맨몸',
  kettlebell: '케틀벨',
  band: '밴드',
  plate: '원판',
  cardioMachine: '유산소 기구',
  other: '기타',
};

export const EQUIPMENT_ORDER: Equipment[] = [
  'barbell',
  'dumbbell',
  'machine',
  'cable',
  'smith',
  'bodyweight',
  'kettlebell',
  'band',
  'plate',
  'cardioMachine',
  'other',
];

export const SET_TYPE_LABEL: Record<SetType, string> = {
  normal: '일반',
  warmup: '웜업',
  drop: '드롭',
  fail: '실패',
  restPause: '레스트포즈',
};

/** 세트 번호 자리에 표시하는 한 글자 배지. */
export const SET_TYPE_BADGE: Record<SetType, string> = {
  normal: '',
  warmup: 'W',
  drop: 'D',
  fail: 'F',
  restPause: 'R',
};

export const TRACK_TYPE_LABEL: Record<TrackType, string> = {
  weightReps: '무게 × 횟수',
  bodyweightReps: '맨몸 횟수',
  time: '시간',
  weightTime: '무게 × 시간',
  cardio: '유산소',
};

export const UNIT_LABEL: Record<Unit, string> = { kg: 'kg', lb: 'lb' };

/** 감정(운동 만족도) 1~5. */
export const FEELING = [
  { value: 1, emoji: '😵', label: '최악' },
  { value: 2, emoji: '😞', label: '별로' },
  { value: 3, emoji: '😐', label: '보통' },
  { value: 4, emoji: '🙂', label: '좋음' },
  { value: 5, emoji: '🔥', label: '최고' },
] as const;
