# BLIND MECH v0.2 — Cockpit Horror (Thinklab Cyber-HUD Vol. 3)

> **3초 훅**: *"No windows. Spot real threats on the drone cam. Fire before hull hits 0%."*
> *"창문 없는 조종석. 드론 캠으로 진짜 위협을 가려 쏘세요."*

`v0.1`의 텍스트 터미널(`TAPE-96 // NIGHT WATCH`)과 완전히 다른 **플레이어블 액션·감시·판별 콕핏 호러 프로토타입**입니다.
`찍고(CAM/SNAP) → 가리고(READOUT) → 쏜다(FIRE)` 루프를 **3분(03:00) · 교대 3회** 동안 버티는 것이 목표입니다.

- 로컬 전용 프로토타입입니다 — GitHub 푸시·itch.io 업로드·외부 계정 수정 없음.
- `work/game-terminal-anomaly-v01/`(v0.1)은 **삭제·수정하지 않았고**, 타이틀의 `CLASSIC MODE · v0.1 ↗` 링크로 보존했습니다.

---

## 1. 실행 방법

```bash
cd work/game-blind-mech-v02
python3 -m http.server 8080
# 브라우저에서  http://127.0.0.1:8080/index.html
```

- 외부 요청 0건(폰트·이미지·사운드 전부 로컬 `assets/`), 빌드 도구·번들러 없음(바닐라 HTML/CSS/JS + Canvas 2D).
- 데스크톱 기준 해상도 `1280×720` (960×540에서도 동작), 모바일 `390×844` 세로 레이아웃 지원.
- 소리는 첫 클릭(교대 시작) 이후에만 재생됩니다(브라우저 자동재생 정책).

### 조작

| 동작 | 키보드 | 마우스 / 터치 |
|---|---|---|
| 조준(방위 N/E/S/W) | `←` `→` 또는 `A` `D`, `1`~`4` | **레이더 클릭**(사분면), 레이더 탭 |
| 드론 캠 스캔(스냅샷 2초) | `Space` | `CAM / SCAN` 버튼 |
| 무기 선택 | `Q`=RAIL · `W`=EMP · `E`=FLARE | 무기 휠 세그먼트(RAIL/EMP/FLARE) 또는 아래 칩 버튼 |
| 발사 | `F` 또는 `Enter` | `FIRE` 버튼 |
| 음소거 | `M` | 헤더 `♪` 버튼 |
| 교대 시작 / 재도전 | `Enter`(타이틀) · `R`(결과 화면) | `BEGIN SHIFT` / `RETRY` |
| 결과 → 타이틀 | `T` / `Esc` | `TITLE` 버튼 |
| 언어 EN ↔ 한국어 | — | 헤더 `EN` / `한국어` (게임 중에도 즉시 전환) |
| 스트리머 모드 | — | 헤더 `STREAMER` 버튼(타이틀에도 있음) |

---

## 2. 게임 규칙 (수치는 화면·코드에 모두 노출)

### 접촉(Contact) 3종 — 스캔 수치와 실루엣으로만 판독

| 분류 | 스캔 열(THERMAL) | 질량(MASS) | 눈(EYES) | 실루엣 특징 | 정답 무기 |
|---|---|---|---|---|---|
| **REAL** 실체 | 72~96°C | 420~940 kg | 0 (바이저 슬릿) | 육중한 장갑 + 어깨 포드 + 코어 발광 | **RAIL** (+100) |
| **MIMIC** 위장체 | 항상 **36.6°C** | 58~76 kg | **2** | 길고 마른 인체 + 눈 두 개 + 글리치 절단면 | **EMP** (+120) |
| **ECHO** 허상 | 10~14°C | **0 kg** | 0 | 고체 없음 — 가로 스캔바 잔상 3중 에코, 링 확산 | **FLARE** (+80, 냉각 −24) |

- **판독 기준 카드(`CONTACT REFERENCE`)** 가 화면 왼편에 항상 있습니다. 분류는 RNG가 아니라 **스캔 수치에서 결정론적으로 도출**됩니다(숨은 규칙 0).
- 레이더의 점 색·모양은 모든 접촉이 동일합니다(분류를 미리 알려주지 않음). 스캔한 접촉에만 ◇ 표시가 남습니다.
- 실시간 드론 캠은 **미보정(unfiltered) 노이즈**만 보여주고 수치는 `---`. `Space`를 누르면 **2.0초 스냅샷**이 고정되어 열/질량/눈 수치와 선명한 실루엣을 보여줍니다(스캔 쿨다운 0.9초).

### 무기 매트릭스(열 = HEAT 0~100, 표시 온도 40~140°C)

| 발사 | 상대가 REAL | 상대가 MIMIC | 상대가 ECHO | 빈 방위 |
|---|---|---|---|---|
| **RAIL** (열 +16, 쿨 0.55s) | **격추 +100** | 튕김: 열 +20, 위장체 1.45× 가속 | **오발**: 열 **+40**, `POSITION EXPOSED`(3초간 전 접촉 1.5× 가속) | 무효(기록만) |
| **EMP** (열 +9, 쿨 0.72s) | 무효(장갑) | **정지 +120** | 무효(회로 없음) | 무효 |
| **FLARE** (열 **−24**, 쿨 0.9s) | 냉각만 | 냉각만 | **소멸 +80** | 냉각만 |

- **과열(OVERHEAT)**: 열이 100에 도달하면 **3.0초 무기 잠금** + 증기 배출(열 30으로 하강) + 그동안 전 접촉 1.35× 가속.
- 자연 냉각: 3.0/초. 실패한 오발 2~3회가 곧 과열로 이어집니다.

### 기체(HULL)와 피해

- REAL 도달: **−25%**, MIMIC 도달: **−20%** (ECHO 도달: 피해 없음, 그냥 소멸).
- 피격 시: 화면 흔들림 + 적색 외곽 플래시 + `HULL BREACH −N% · 분류 · 구역` 배너/로그 + **해당 부위(코어/우팔/다리/좌팔) 점멸** + `hull_intact → hull_damaged → hull_critical` 종이인형 교체.
- 33% 이하: `HULL CRITICAL` 경고 스트립 애니메이션 + 저음 크리크 + 원자로 루프음.
- **HULL 0% → GAME OVER 해설 화면**: 왜 맞았는지 1줄(어느 구역·어떤 분류·필요 무기) + 마지막 스캔 수치 판정 + **마지막 드론 캠 스냅샷 이미지(증거)** + 전적. 킬러를 스캔하지 않았으면 "스캔하지 않음"을 명시하고 직전 다른 접촉 스냅샷을 "OTHER CONTACT" 라벨로 보여줍니다.
- **03:00 생존 → SHIFT SURVIVED**: 반전 1줄(*"03:00, 레이더가 잠잠해졌습니다. 접촉이 하나 남았습니다 — 당신의 응답기, 0.4km 밖에서 접근 중."*) + 교대 일지/점수/최고기록.

### 교대(워치) 3회 — 03:00

| 교대 | 시간 | 접근 속도 | 스폰 간격 | 동시 최대 | 분류 비율(10개 가방) |
|---|---|---|---|---|---|
| WATCH 1 | 00:00–01:00 | 0.058 r/s (≈15.5s) | 6.5s | 3 | REAL 5 / MIMIC 2 / ECHO 3 (첫 접촉은 REAL 고정) |
| WATCH 2 | 01:00–02:00 | 0.068 r/s (≈13.2s) | 5.4s | 3 | REAL 3 / MIMIC 4 / ECHO 3 |
| WATCH 3 | 02:00–03:00 | 0.078 r/s (≈11.5s) | 4.6s | 3 | REAL 4 / MIMIC 3 / ECHO 3 |

- 분류는 섞인 '가방(bag)'에서 뽑아 연속 편중을 줄였습니다.
- 접촉이 가까워질수록 **심장 박동 겸 레이더 핑(`radar_ping_deep`) 간격이 1.5s → 0.42s로 단축**되고, 0.26 이내 진입 시 `missile_lock_alarm` + 로그, 시간 표시가 적색 점멸합니다.
- 점수/최고기록은 `localStorage`의 `blindmech_v02_best`에 저장(실패 시 조용히 무시).

---

## 3. 폴더 구조

```
work/game-blind-mech-v02/
  index.html            콕핏 DOM(헤더·3열 그리드·타이틀·결과 화면)
  css/style.css         Tactical Amber 테마, 9-slice 패널, 반응형(≤900px 모바일, ≤660px 높이)
  js/i18n.js            EN / KR 문자열 전체
  js/audio.js           Vol.3 SFX 풀 재생·루프 페이드·마스터 볼륨·음소거·STREAMER 게인 상한
  js/render.js          Canvas: 드론 캠(절차적 실루엣/스냅샷/노이즈) + 전술 레이더
  js/game.js            상태 머신(타이틀→교대→결과), 입력, 열/과열, 스폰, 해설 화면
  assets/
    theme/instruments/  Vol.3 계기 22 (hull 3종, weapon wheel 6, reticle 4, drone_feed_overlay,
                        radar_tactical_disc(+clean), compass_tape, dual_gauge 5 등)
    theme/hud/          Vol.3 HUD 15 (radar_disc, radar_sweep, sonar_ring, compass_strip 등)
    theme/panels/       Vol.3 패널 13 (panel_9slice, weapon_card 3종, banner_alert 등)
    theme/buttons/      Vol.3 버튼 19 (btn_fire/command/danger/primary/pill/icon 상태별)
    theme/bars/         Vol.3 바 10 (bar_heat_frame/fill/fill_hot, bar_hp, tick_scale 등)
    theme/controls/     Vol.3 컨트롤 6 (keycap, toggle 등)
    theme/anim/         Vol.3 애니메이션 스트립 2 (warning_banner_strip 12f, drone_scan_strip 14f)
    sfx/                Vol.3 OGG 34 (레이더·락온·무기·과열/파손 경보·서보·콕핏 루프)
    fonts/              Thinklab Glyph 4종 + NanumGothic KR 서브셋 2종(350자)
    licenses/           Vol.3 · Glyph · NanumGothic(OFL) 라이선스
  screenshots/          shot_*.png (아래 §6)
  tools/
    playtest.py         Playwright 자동 플레이테스트 (layout / ui / flow / survive)
    subset_fonts.py     한국어 폰트 서브셋 생성
    playtest_report_*.json  각 단계 실행 결과 원본
  README.md / DESIGN_V02.md
```

**에셋 용량(전체 합계 2.77 MB, 10 MB 미만)**

| 구분 | 파일 수 | 용량 |
|---|---:|---:|
| Vol.3 테마 이미지(instruments+hud+panels+buttons+bars+controls+anim) | 87 | 2.07 MB |
| Vol.3 SFX (OGG) | 34 | 0.53 MB |
| 폰트 (Glyph 4 + NanumGothic 서브셋 2) | 6 | 0.50 MB |
| 라이선스/카탈로그 | 5 | 0.04 MB |
| **합계(assets/)** | **132** | **2.77 MB** |

> `radar_tactical_disc_clean.png`은 Vol.3 원본 `radar_tactical_disc.png`에서 미리 박혀 있던 예시 접촉 5개와 고정 스윕을 8방향 회전 최소값으로 제거한 파생본입니다(라이선스가 수정·재합성을 허용). 그 외 Vol.3 PNG/OGG는 원본 그대로 복사했습니다.

---

## 4. 안전·접근성·현지화

- **소리**: Vol.3 기계/전술 SFX(최고 피크 −1 dBFS)만 사용, 점프스케어·큰 소리 연출 없음. 타이틀에 안전 문구, 음량 슬라이더(기본 70), `♪` 음소거, 첫 사용자 제스처 이후 재생.
- **STREAMER MODE(1클릭)**: 유효 게인을 **0.32 이하로 상한**(일반 0.85) + 재생 속도 1.05 상한 + 스캔/피격 화면 플래시 강도 0.2 이하로 완화 + 카메라 흔들림 35%.
- **브라우저 API 미사용**: 카메라·마이크·클립보드·알림·파일 접근 없음. 런타임 외부 요청 0.
- **색만으로 정보 전달 금지**: 분류는 수치(열/질량/눈) + 실루엣 모양 + 로그의 분류명으로 표기. 접촉 점은 모두 같은 색, 위험 근접만 색·크기·링 애니메이션 병행.
- **키보드만으로 완주 가능**: `1–4/←→` 조준, `Space` 스캔, `Q/W/E` 무기, `F` 발사, `R` 재도전, `T` 타이틀.
- **현지화**: EN/KR 실시간 토글(헤더). 로그·결과 화면도 전환 시 재렌더. KR 폰트는 게임에 쓰인 350자 서브셋(NanumGothic, OFL).
- **해상도**: 1280×720(1화면 무스크롤), 960×540, 390×844(세로 1열, 가로 오버플로 0) 자동 테스트 통과.

---

## 5. 자동 검증 (Playwright 헤드리스 Chromium)

```bash
python3 tools/playtest.py layout   # 20/20 PASS
python3 tools/playtest.py ui       # 15/15 PASS
python3 tools/playtest.py flow     # 47/47 PASS  (약 100초)
python3 tools/playtest.py survive  #  7/7  PASS  (약 200초, 봇이 실제 입력으로 03:00 완주)
# 또는 python3 tools/playtest.py all
```

모든 게임플레이 입력은 **실제 클릭·키 입력**(Playwright `click` / `keyboard.press`)으로 수행하며, 테스트는 `window.__BLIND_MECH__.state`(읽기 전용 훅)를 읽어 다음 키를 고르고 결과를 단언합니다.

| 단계 | 확인 내용 | 결과 |
|---|---|---|
| layout | 1280×720 / 390×844 / 960×540 — 타이틀·플레이·스냅샷 상태 가로 오버플로 0, 데스크톱 1화면 무스크롤, 콘솔 에러 0, 실패 요청 0 | 20/20 |
| ui | CLASSIC(v0.1) 링크·원본 보존, KR 실시간 전환·한국어 HUD 렌더, STREAMER 게인 상한(0.70→0.32), 음소거, 휠 세그먼트 클릭, 빈 방위 스캔 처리 | 15/15 |
| flow | 시작 → 방위 회전(키·레이더 클릭) → CAM 스캔(REAL 판독) → 무기 선택(Q/W/E·칩) → RAIL 격추(+100, 열 +16) → ECHO 오발 3회(열 +40씩) → **OVERHEAT 3초 잠금·잠금 중 발사 무시·해제 후 30%** → 미방어 피격(HULL 감소·부위 점멸) → GAME OVER 해설·스냅샷 증거 → `R` 재시작 | 47/47 |
| survive | 봇이 실제 키 입력만으로 03:00 완주 → SHIFT SURVIVED 반전 문장·점수/최고기록 localStorage | 7/7 |

- 자동 테스트는 **헤드리스 Chromium** 기준입니다. 실제 사람의 손맛·난이도 체감(특히 1교대 후반~3교대)은 아직 사람이 직접 플레이해 확인하지 않았습니다(§7).

---

## 6. 스크린샷 (`screenshots/`)

| 파일 | 내용 |
|---|---|
| `shot_title.png` | 1280×720 타이틀 — 1줄 훅 + 3규칙 + 콕핏 배경 |
| `shot_radar_live.png` | 플레이 중 실시간 레이더(접촉 접근) + 미보정 드론 캠 + 전술 HUD |
| `shot_drone_cam.png` | CAM 스캔 스냅샷 — REAL 실루엣 + THERMAL/MASS/EYES |
| `shot_snapshot_echo.png` | ECHO(허상) 스냅샷 — 11.7°C / 0 kg / 고체 없음 |
| `shot_overheat.png` | 오발 후 OVERHEAT — 증기 배출 배너 + 무기 잠금 + 열 게이지 |
| `shot_hit_alert.png` | 피격 순간 — HULL BREACH 배너, 적색 경보, 파손 부위 점멸, HULL 80% |
| `shot_gameover.png` | GAME OVER 해설 화면 — 이유 1줄 + 스냅샷 증거 + 전적 |
| `shot_survived.png` | 03:00 SHIFT SURVIVED — 반전 1줄 + 교대 일지 |
| `shot_play_kr.png` | 한국어 플레이 화면(스냅샷) |
| `shot_mobile.png` / `shot_mobile_title.png` | 390×844 모바일 플레이·타이틀 |
| `shot_960x540.png` | 960×540 축소 데스크톱 |

---

## 7. 알려진 한계 / 다음 단계

- **사람 플레이테스트 미실시**: 자동 테스트(봇)는 100% 정확 판독으로 3분을 버텼습니다(피격 0). 사람 기준 난이도·체감 텐션은 직접 플레이로 조정이 필요합니다(특히 3교대 스폰 간격 4.6s, 과열 잠금 3s).
- **드론 캠 오버레이**: `drone_feed_overlay.png`에 박힌 장식 문구(ZOOM X2.4, ALT 148M 등)는 고정값이며 실제 게임 수치는 아래 `readout` 패널·태그가 담당합니다.
- **평면 실루엣**: 접촉 실루엣은 Canvas 2D 절차적 드로잉입니다(외부 스프라이트 없음). 필요하면 Vol.3 애니메이션 스트립 `hull_damage_strip`·`target_lock_strip` 등을 추가로 연결할 수 있습니다.
- **오디오**: 헤드리스 테스트 환경에서는 실제 소리 출력을 검증하지 못했고, 파일 로드/404·게인 로직만 검증했습니다.
- **itch.io 슬롯**: Vol.3 자산을 쓰는 새 프로젝트 슬롯이 필요할 수 있음(이번 작업 범위 외, 미확인).
- **향후(선택)**: 교대별 시각 에스컬레이션(Vol.1/2 톤 → Vol.3 앰버 → TAPE-96 CRT), 일일 시드 챌린지, 리더보드, 2차 창작용 1초 클립 포인트 강화.

---

## 8. 라이선스 / 크레딧

- UI·계기·SFX: **Thinklab Cyber-HUD Vol. 3** (`assets/licenses/Thinklab-Cyber-HUD-Vol3-LICENSE.txt`) — 개인·상업 프로젝트 사용, 수정, 게임 동봉 허용(에셋팩 재판매 금지).
- 폰트: **Thinklab Glyph** (`Thinklab-Glyph-LICENSE.txt`) · **NanumGothic** 서브셋(OFL 1.1, `NanumGothic-NOTICE.txt`).
- 사운드 카탈로그 원본: `assets/licenses/SFX_CATALOG_Vol3.csv`.
