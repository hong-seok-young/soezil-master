/**
 * 부위별 볼륨 히트맵.
 *
 * 앞/뒤를 토글하는 인체 실루엣에 근육군별 볼륨을 색 농도로 칠한다. 해부도 수준의 정밀함이
 * 목표가 아니라 "이번 주에 등을 덜 했구나"를 3초 안에 알아채게 하는 것이 목표다.
 * viewBox 는 0 0 200 400 고정이고 좌우 대칭이라, 좌표를 손으로 조정해도 형태가 깨지지 않는다.
 */
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';

import { Chip, ChipRow, Text } from '@/components/ui';
import { formatVolume } from '@/lib/format';
import { MUSCLE_GROUP_LABEL } from '@/lib/labels';
import { Spacing, useColors } from '@/theme';
import type { MuscleGroup } from '@/types/models';

export type BodyMapProps = {
  volumeByGroup: Partial<Record<MuscleGroup, number>>;
  height?: number;
};

type Side = 'front' | 'back';

/** 색칠 대상. cardio/etc 는 특정 부위가 없어 칠하지 않는다. */
type PaintGroup = Extract<MuscleGroup, 'chest' | 'back' | 'shoulder' | 'arm' | 'leg' | 'core'>;

type Region = {
  group: PaintGroup;
  /** 같은 근육군이 여러 조각으로 나뉘어 있어도 하나로 취급한다. */
  paths: string[];
};

const VIEW_W = 200;
const VIEW_H = 400;

/* ── 실루엣(항상 그려지는 윤곽) ────────────────────────────────────────────── */

/** 몸통 + 팔 + 다리. 앞뒤 공통으로 쓴다(뒤에서 봐도 실루엣은 같다). */
const SILHOUETTE = [
  // 목
  'M92 44 h16 v14 h-16 z',
  // 몸통 (어깨에서 골반까지, 허리에서 살짝 들어간다)
  'M70 58 C82 54 118 54 130 58 L136 96 L134 150 L128 196 L72 196 L66 150 L64 96 Z',
  // 왼팔
  'M64 66 C54 70 48 86 46 104 L42 152 L40 196 L54 198 L58 152 L64 110 Z',
  // 오른팔
  'M136 66 C146 70 152 86 154 104 L158 152 L160 196 L146 198 L142 152 L136 110 Z',
  // 왼다리
  'M74 196 L70 262 L72 330 L76 372 L94 372 L94 330 L96 262 L98 196 Z',
  // 오른다리
  'M126 196 L130 262 L128 330 L124 372 L106 372 L106 330 L104 262 L102 196 Z',
];

/* ── 근육군 영역 ──────────────────────────────────────────────────────────── */

const FRONT: Region[] = [
  {
    group: 'shoulder',
    paths: [
      'M64 66 C56 70 50 82 49 96 L66 100 L70 70 Z', // 좌 전면 삼각
      'M136 66 C144 70 150 82 151 96 L134 100 L130 70 Z', // 우 전면 삼각
    ],
  },
  {
    group: 'chest',
    paths: [
      'M72 62 C84 58 98 58 99 60 L99 108 C88 110 76 104 70 96 Z', // 좌 대흉근
      'M128 62 C116 58 102 58 101 60 L101 108 C112 110 124 104 130 96 Z', // 우 대흉근
    ],
  },
  {
    group: 'arm',
    paths: [
      'M49 98 L66 102 L62 132 L46 128 Z', // 좌 이두
      'M151 98 L134 102 L138 132 L154 128 Z', // 우 이두
      'M46 130 L61 134 L57 168 L42 164 Z', // 좌 전완
      'M154 130 L139 134 L143 168 L158 164 Z', // 우 전완
    ],
  },
  {
    group: 'core',
    paths: [
      'M84 112 L116 112 L114 158 L86 158 Z', // 복근
      'M78 116 L83 114 L85 156 L79 152 Z', // 좌 복사근
      'M122 116 L117 114 L115 156 L121 152 Z', // 우 복사근
    ],
  },
  {
    group: 'leg',
    paths: [
      'M76 200 L96 200 L94 276 L74 276 Z', // 좌 대퇴사두
      'M124 200 L104 200 L106 276 L126 276 Z', // 우 대퇴사두
      'M76 300 L92 300 L90 344 L78 344 Z', // 좌 종아리(앞)
      'M124 300 L108 300 L110 344 L122 344 Z', // 우 종아리(앞)
    ],
  },
];

const BACK: Region[] = [
  {
    group: 'shoulder',
    paths: [
      'M64 66 C56 70 50 82 49 96 L66 100 L70 70 Z', // 좌 후면 삼각
      'M136 66 C144 70 150 82 151 96 L134 100 L130 70 Z', // 우 후면 삼각
    ],
  },
  {
    group: 'back',
    paths: [
      'M74 60 L126 60 L122 82 L78 82 Z', // 승모
      'M76 84 L124 84 L130 128 L118 152 L82 152 L70 128 Z', // 광배
      'M84 154 L116 154 L114 180 L86 180 Z', // 하부 등/기립근
    ],
  },
  {
    group: 'arm',
    paths: [
      'M49 98 L66 102 L62 132 L46 128 Z', // 좌 삼두
      'M151 98 L134 102 L138 132 L154 128 Z', // 우 삼두
      'M46 130 L61 134 L57 168 L42 164 Z', // 좌 전완
      'M154 130 L139 134 L143 168 L158 164 Z', // 우 전완
    ],
  },
  {
    group: 'leg',
    paths: [
      'M74 186 L126 186 L128 224 L72 224 Z', // 둔근
      'M74 228 L96 228 L94 288 L76 288 Z', // 좌 햄스트링
      'M126 228 L104 228 L106 288 L124 288 Z', // 우 햄스트링
      'M76 300 L92 300 L90 348 L78 348 Z', // 좌 종아리
      'M124 300 L108 300 L110 348 L122 348 Z', // 우 종아리
    ],
  },
];

/** 0~1 강도를 heatEmpty → primary 사이 색으로 보간한다. */
function mixHex(from: string, to: string, t: number): string {
  const parse = (hex: string) => {
    const h = hex.replace('#', '');
    const full =
      h.length === 3
        ? h
            .split('')
            .map((c) => c + c)
            .join('')
        : h;
    return [
      parseInt(full.slice(0, 2), 16),
      parseInt(full.slice(2, 4), 16),
      parseInt(full.slice(4, 6), 16),
    ];
  };
  const a = parse(from);
  const b = parse(to);
  const k = Math.max(0, Math.min(1, t));
  const ch = (i: number) => Math.round(a[i] + (b[i] - a[i]) * k);
  return `rgb(${ch(0)}, ${ch(1)}, ${ch(2)})`;
}

export function BodyMap({ volumeByGroup, height = 300 }: BodyMapProps) {
  const colors = useColors();
  const [side, setSide] = useState<Side>('front');
  const [picked, setPicked] = useState<PaintGroup | null>(null);

  const max = useMemo(
    () => Math.max(0, ...Object.values(volumeByGroup).map((v) => v ?? 0)),
    [volumeByGroup],
  );

  const regions = side === 'front' ? FRONT : BACK;

  /** 강도 0 이면 heatEmpty 그대로. 최소 강도를 0.12 로 깔아 "했지만 적음"이 보이게 한다. */
  const fillFor = (group: PaintGroup) => {
    const v = volumeByGroup[group] ?? 0;
    if (v <= 0 || max <= 0) return colors.heatEmpty;
    return mixHex(colors.heatEmpty, colors.primary, 0.12 + (v / max) * 0.88);
  };

  const pickedVolume = picked ? (volumeByGroup[picked] ?? 0) : 0;

  return (
    <View style={styles.root}>
      <ChipRow>
        <Chip label="앞" selected={side === 'front'} onPress={() => setSide('front')} />
        <Chip label="뒤" selected={side === 'back'} onPress={() => setSide('back')} />
      </ChipRow>

      <View style={[styles.canvas, { height }]}>
        <Svg width="100%" height="100%" viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}>
          {/* 실루엣: 칠하지 않는 부분(머리·목·손발)도 사람 형태로 보이게 깔아준다. */}
          <G>
            <Circle cx={100} cy={26} r={19} fill={colors.heatEmpty} stroke={colors.borderStrong} strokeWidth={1.5} />
            {SILHOUETTE.map((d, i) => (
              <Path
                key={`sil-${i}`}
                d={d}
                fill={colors.heatEmpty}
                stroke={colors.borderStrong}
                strokeWidth={1.5}
              />
            ))}
          </G>

          {/* 근육군 영역 */}
          {regions.map((region) =>
            region.paths.map((d, i) => (
              <Path
                key={`${side}-${region.group}-${i}`}
                d={d}
                fill={fillFor(region.group)}
                stroke={picked === region.group ? colors.text : colors.borderStrong}
                strokeWidth={picked === region.group ? 2 : 0.8}
                onPress={() => setPicked((p) => (p === region.group ? null : region.group))}
              />
            )),
          )}
        </Svg>
      </View>

      <View style={styles.footer}>
        {picked ? (
          <Text variant="footnote" weight="semibold" center>
            {MUSCLE_GROUP_LABEL[picked]}
            <Text variant="footnote" color="textDim">
              {'  '}
              {pickedVolume > 0 ? formatVolume(pickedVolume) : '기록 없음'}
            </Text>
          </Text>
        ) : (
          <Text variant="caption" color="textFaint" center>
            부위를 눌러 볼륨을 확인하세요
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: Spacing.md, alignItems: 'center' },
  canvas: { width: '100%', alignItems: 'center' },
  footer: { minHeight: 20, justifyContent: 'center' },
});
