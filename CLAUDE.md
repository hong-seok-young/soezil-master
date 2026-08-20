# 쇠질 마스터 (Soezil Master)

플릭(Flick) 스타일 헬스 운동 기록·관리 앱. Expo(React Native) + expo-router + SQLite(로컬 원본) +
Supabase(선택적 클라우드 백업/로그인).

## 반드시 지킬 것

- **Expo SDK 57 / React Native 0.86 / React 19.2 / expo-router 57.** API 가 바뀌었으니
  헷갈리면 https://docs.expo.dev/versions/v57.0.0/ 의 해당 버전 문서를 확인한다.
- **`@react-navigation/*` 를 직접 import 하지 않는다.** SDK 56+ 부터 금지. `expo-router` 가 내보내는
  것만 쓴다 (`Stack`, `Tabs`, `Slot`, `Link`, `Redirect`, `useRouter`, `useLocalSearchParams`,
  `useNavigation`, `useFocusEffect`, `usePathname`, `ThemeProvider`, `DarkTheme`, `DefaultTheme`).
- 경로 alias: `@/*` → `src/*`, `@/assets/*` → `assets/*`.
- 화면/문구는 **전부 한국어**. 코드 주석도 한국어.
- 색은 하드코딩 금지. `useColors()` 로 받아 쓴다. 간격/반경/폰트는 `@/theme` 토큰만 쓴다.
- 무게는 **내부적으로 항상 kg**. 표시할 때만 `formatWeight(kg, unit)` 로 변환한다.
- 시각은 **epoch milliseconds(number)**. 순수 날짜는 `'YYYY-MM-DD'`.
- 1RM·볼륨 계산은 `@/lib/strength` 함수만 쓴다. 화면에서 직접 계산하지 않는다.
- 새 파일을 만들 때 이미 있는 파일의 주석 밀도·네이밍·구조를 따른다.

## 구조

```
src/
  app/                 expo-router 라우트 (파일 기반)
  components/ui/       버튼·카드·입력 등 프리미티브
  components/charts/   react-native-svg 로 직접 그린 차트
  components/workout/  운동 진행 화면 전용 조각
  db/                  SQLite: schema / client / sql 헬퍼
  db/repo/             테이블별 조회·변경 함수 (화면은 여기만 호출)
  data/                기본 운동 시드 데이터
  lib/                 순수 유틸 (날짜·포맷·근력계산·kv·id)
  store/               zustand 스토어 (진행 중 세션, 설정 등)
  sync/                Supabase 동기화 엔진
  theme/               디자인 토큰 + ThemeProvider
  types/               도메인 모델
```

## 데이터 흐름

로컬 SQLite 가 **단일 원본(source of truth)**. 화면은 repo 함수를 부르고, repo 는 SQLite 만 만진다.
Supabase 는 뒤에서 밀고/당기는 백업 계층이며, 없어도 앱은 100% 동작해야 한다.

- 로그아웃 상태의 데이터는 `user_id = 'local'`.
- 로그인하면 `'local'` 행을 실제 user id 로 승격시킨 뒤 push 한다.
- 기본 제공 운동은 `user_id = 'global'`, `dirty = 0` 이고 동기화 대상이 아니다.

자세한 함수 시그니처는 `docs/CONTRACT.md` 참고.
