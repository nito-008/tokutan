# University of Tsukuba Graduation Requirement Checker

## 作業の分担

親はオーケストレーターとして、依頼の解釈、分担、統合、検証、利用者への報告を担当する。調査・実装・独立したレビューは原則サブエージェントに委任する。単純な応答、利用者が委任を望まない場合、委任できない環境は例外とする。

1. 親は依存関係と変更範囲を整理し、独立した作業を並行して割り当てる。各担当に目的、変更可能なファイル、受け入れ条件、返すべき検証結果を渡す。同じファイルを同時に編集させない。
2. 親が起動前に利用可能なモデルと推論強度を確認し、[作業別の選択基準](docs/development.md)で担当ごとに選ぶ。`list_agent_models` が使える場合はその一覧を優先する。モデルを指定する場合は起動ツールに応じて履歴の継承を切り（`fork_turns="none"` または `fork_context=false`）、必要な情報だけ渡す。個人情報を含む会話全体をコピーしない。モデルを指定できない場合は親の設定を継承する。
3. 子は担当範囲を実施し、追加の分担やモデル変更が必要なら親に返す。子は再委任・コミット・公開を行わない。親は結果と実際の差分を照合し、検証とローカルコミットを行う。公開には別途利用者の明示指示が必要。

## 開発時の判断

- 修正前に原因と、変えてよい範囲・維持する挙動を特定する。個別のデータ、文言、画面に合わせた場当たり的な対処は禁止。再発防止には原因に対応する共通処理や、別の例にも適用できる不変条件・変更前後の比較を使う。事例は再現用の入力に留め、テストに個人情報を残さない。
- 共通化や整理で既存の挙動・表示を変えない。表示の変更範囲は依頼から先に決め、比較結果を後付けで一括許可しない。依頼外の差分は発生源で直す。
- 依頼のない表示・文言・書体の変更をしない。UIテストは原則不要。編集・新規作成は無効のまま、配布データは永続化しない。保存済みの成績、設定、インポートは維持する。
- 承認を要する操作は対象を特定した利用者の明示指示がある場合に限る。前の許可を使い回さない。フックを無効化したり、別の経路で実行したりしない。詳細は [開発時の検査](docs/development.md) を参照。

## Project Overview

A web application for University of Tsukuba students to check their graduation requirements. It reads CSV data exported from TWINS and visualizes the achievement status of graduation requirements.

## Tech Stack

- **Framework**: SolidStart + SolidUI
- **Styling**: TailwindCSS
- **Database**: IndexedDB (In-browser persistence)
- **Course Data Source**: [筑波大学公式KdB](https://kdb.tsukuba.ac.jp/)。卒業要件には入学年度、履修科目の照合にはTWINSの開講年度を使う。

## Key Features

### Tab 1: Graduation Requirement Checker

1. **Import TWINS CSV Data**: Parse and load course history.
2. **Achievement Status Visualization**: Display progress using donut charts, etc.
3. **Detailed Requirements**: Show achievement status for each specific requirement category.
4. **Customization**: Support for different colleges (Gakurui) and admission years.
5. **Export/Import Requirements**: Share graduation requirement definitions via JSON.

## Data Structure Overview

### Input Data

- **TWINS CSV**: Student ID, Course ID, Course Name, Credits, Grade, etc.
- **kdb.json**: Course details (Course ID, Course Name, Credits, Semester, etc.).

### Saved Data (IndexedDB)

- Graduation Requirement Definitions (JSON)
- User's Course Data
- Settings & Preferences

## ID Conventions

All data entities use a unique identifier following a consistent naming pattern:

### ID Format

```
[4-character prefix]_[nanoid-generated ID]
```

### Entity Prefixes

- `requ`: Requirement
- `ctgy`: Category
- `sbct`: SubCategory
- `grup`: Group
- `rule`: RequirementRule

### Generating IDs

When generating a new unique ID, use nanoid:

```bash
npx nanoid
```

Then prepend the appropriate 4-character prefix followed by an underscore.

**Example**: `catg_V1StGXR8_Z5jdHi6B-myT`

## SolidUI

- UI components adopt SolidUI ([https://www.solid-ui.com/](https://www.solid-ui.com/)).
- Use `npx solidui-cli@latest add [ID]` to copy any component into the project.
- Before implementing custom components, check the SolidUI component list for a suitable component and minimize custom implementations whenever possible.
- The list of components is shown below.

| Component Name      | ID (Install)      | Description                                                                                        |
| :------------------ | :---------------- | :------------------------------------------------------------------------------------------------- |
| **Accordion**       | `accordion`       | A vertically stacked set of interactive headings that each reveal a section of content.            |
| **Alert**           | `alert`           | Displays a callout for user attention.                                                             |
| **Alert Dialog**    | `alert-dialog`    | A modal dialog that interrupts the user with important content and expects a response.             |
| **Aspect Ratio**    | `aspect-ratio`    | Displays content within a desired ratio.                                                           |
| **Avatar**          | `avatar`          | An image element with a fallback for representing the user.                                        |
| **Badge**           | `badge`           | Displays a badge or a component that looks like a badge.                                           |
| **Badge Delta**     | `badge-delta`     | Displays a badge with a delta indicator (Positive/Negative).                                       |
| **Bar List**        | `bar-list`        | Horizontal bars with a customizable label inside.                                                  |
| **Breadcrumb**      | `breadcrumb`      | Displays the path to the current resource using a hierarchy of links.                              |
| **Button**          | `button`          | Displays a button or a component that looks like a button.                                         |
| **Callout**         | `callout`         | Displays a callout for user attention or short messages.                                           |
| **Card**            | `card`            | Displays a card with header, content, and footer.                                                  |
| **Carousel**        | `carousel`        | A carousel with motion and swipe built using Embla.                                                |
| **Charts**          | `charts`          | A collection of different chart components using Chart.js.                                         |
| **Checkbox**        | `checkbox`        | A control that allows the user to toggle between checked and not checked.                          |
| **Collapsible**     | `collapsible`     | An interactive component which expands/collapses a panel.                                          |
| **Combobox**        | `combobox`        | Autocomplete input and command palette with a list of suggestions.                                 |
| **Command**         | `command`         | Fast, composable, unstyled command menu for React.                                                 |
| **Context Menu**    | `context-menu`    | Displays a menu to the user — usually a list of actions or functions — triggered by a right-click. |
| **Date Picker**     | `date-picker`     | A date picker component with range and presets.                                                    |
| **Delta Bar**       | `delta-bar`       | Visualizes positive or negative values with directed bars.                                         |
| **Dialog**          | `dialog`          | A window overlaid on either the primary window or another dialog window.                           |
| **Drawer**          | `drawer`          | A drawer component that slides out from the edge of the screen.                                    |
| **Dropdown Menu**   | `dropdown-menu`   | Displays a menu to the user — such as a set of actions or functions — triggered by a button.       |
| **Flex**            | `flex`            | Creates a flex container which enables flex context for all its direct children.                   |
| **Grid**            | `grid`            | Creates a grid container for layout.                                                               |
| **Hover Card**      | `hover-card`      | For sighted users to preview content available behind a link.                                      |
| **Label**           | `label`           | Renders an accessible label associated with controls.                                              |
| **Menubar**         | `menubar`         | A visually persistent menu common in desktop applications.                                         |
| **Navigation Menu** | `navigation-menu` | A collection of links for navigating websites.                                                     |
| **Number Field**    | `number-field`    | A specialized input field for numeric values.                                                      |
| **OTP Field**       | `otp-field`       | An input field for One-Time Passwords (OTP).                                                       |
| **Pagination**      | `pagination`      | Pagination with page navigation, next and previous links.                                          |
| **Popover**         | `popover`         | Displays rich content in a portal, triggered by a button.                                          |
| **Progress**        | `progress`        | Displays an indicator showing the completion progress of a task.                                   |
| **Progress Circle** | `progress-circle` | A circular progress indicator.                                                                     |
| **Radio Group**     | `radio-group`     | A set of checkable buttons where no more than one can be checked at a time.                        |
| **Resizable**       | `resizable`       | Accessible resizable panel groups and layouts.                                                     |
| **Select**          | `select`          | Displays a list of options for the user to pick from—triggered by a button.                        |
| **Separator**       | `separator`       | Visually or semantically separates content.                                                        |
| **Sheet**           | `sheet`           | Extends the Dialog component to display content that complements the main screen.                  |
| **Sidebar**         | `sidebar`         | A composable, themeable and customizable sidebar component.                                        |
| **Skeleton**        | `skeleton`        | Used to show a placeholder while content is loading.                                               |
| **Slider**          | `slider`          | An input where the user selects a value from within a given range.                                 |
| **Sonner**          | `sonner`          | An opinionated toast component.                                                                    |
| **Switch**          | `switch`          | A control that allows the user to toggle between checked and not checked.                          |
| **Table**           | `table`           | A responsive table component.                                                                      |
| **Tabs**            | `tabs`            | A set of layered sections of content—known as tab panels—that are displayed one at a time.         |
| **Text Field**      | `text-field`      | Displays a form input field or a component that looks like an input field.                         |
| **Timeline**        | `timeline`        | Visualizes events in a chronological order.                                                        |
| **Toast**           | `toast`           | A succinct message that is displayed temporarily.                                                  |
| **Toggle**          | `toggle`          | A two-state button that can be either on or off.                                                   |
| **Toggle Group**    | `toggle-group`    | A set of two-state buttons that can be toggled on or off.                                          |
| **Tooltip**         | `tooltip`         | A popup that displays information related to an element when hovered or focused.                   |

## Comment Guidelines

- Document functions with appropriate JsDoc comments in Japanese, describing parameters and return values.

## Planning Mode

- When told "Plan mode", do not implement at first; only produce an implementation plan.
- If anything is unclear while drafting the plan, ask the user with three options plus a custom input.
- If there are multiple questions, ask them one at a time.
- Once the plan is complete, follow it faithfully during implementation.

## Git Operations

- Please commit in Japanese at the timing of feature-by-feature, document updates, library updates, etc.
- resetは禁止。push・本番反映は今回の明示許可がない限り禁止。既存の定期更新は検証済みの公式KdBデータ2ファイルに限る。

## Task Completion

- After completing a task, run `npm run fix`, `npm run typecheck` and `npm run verify`. If errors occur, fix them.

## Shell Operations (Character encoding error instructions for Codex)

**Rule:** In each command, **define → use**. Do **not** escape `$`. Use generic `'path/to/file.ext'`.

---

### 1) READ (UTF‑8 no BOM, line‑numbered)

```bash
bash -lc 'powershell -NoLogo -Command "
$OutputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false);
Set-Location -LiteralPath (Convert-Path .);
function Get-Lines { param([string]$Path,[int]$Skip=0,[int]$First=40)
  $enc=[Text.UTF8Encoding]::new($false)
  $text=[IO.File]::ReadAllText($Path,$enc)
  if($text.Length -gt 0 -and $text[0] -eq [char]0xFEFF){ $text=$text.Substring(1) }
  $ls=$text -split \"`r?`n\"
  for($i=$Skip; $i -lt [Math]::Min($Skip+$First,$ls.Length); $i++){ \"{0:D4}: {1}\" -f ($i+1), $ls[$i] }
}
Get-Lines -Path \"path/to/file.ext\" -First 120 -Skip 0
"'
```

---

### 2) WRITE (UTF‑8 no BOM, atomic replace, backup)

```bash
bash -lc 'powershell -NoLogo -Command "
$OutputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false);
Set-Location -LiteralPath (Convert-Path .);
function Write-Utf8NoBom { param([string]$Path,[string]$Content)
  $dir = Split-Path -Parent $Path
  if (-not (Test-Path $dir)) {
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
  }
  $tmp = [IO.Path]::GetTempFileName()
  try {
    $enc = [Text.UTF8Encoding]::new($false)
    [IO.File]::WriteAllText($tmp,$Content,$enc)
    Move-Item $tmp $Path -Force
  }
  finally {
    if (Test-Path $tmp) {
      Remove-Item $tmp -Force -ErrorAction SilentlyContinue
    }
  }
}
$file = "path/to/your_file.ext"
$enc  = [Text.UTF8Encoding]::new($false)
$old  = (Test-Path $file) ? ([IO.File]::ReadAllText($file,$enc)) : ''
Write-Utf8NoBom -Path $file -Content ($old+"`nYOUR_TEXT_HERE`n")
"'
```
