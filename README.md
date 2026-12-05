# １対１指導　ALIEKチェック (`one-on-one-lens`)

## アプリ概要

学習塾の「１対１指導」に特化した振り返り支援 Web アプリです。
iPad 版 Safari の音声文字起こし機能（Web Speech API）を使って授業をリアルタイムにテキスト化し、そのままワンストップで AI 分析・PDF 保存まで行えます。

## 主な機能

- **iPad Safari 対応のリアルタイム文字起こし**
  - 録音開始・一時停止／再開・録音停止をワンタップで操作
  - 無音や長時間録音で認識が切れても自動再接続して追記
  - 画面スリープ抑止（Screen Wake Lock）＆ブラウザ内への下書き自動退避
  - 停止後のテキスト手動修正・直接貼り付けにも対応
- **授業情報（4項目）**
  - 実施日（デフォルト：当日）
  - 時間（デフォルト：現在時刻）
  - 教室名
  - メモ
- **AI による１対１指導 ALIEK チェック**
  - **行動回数カウント（3項目）**
    - 生徒を承認した回数
    - 生徒が説明した回数
    - 生徒に質問（発問）した回数
  - **当社基準5軸 ALIEK（5段階評価＋根拠）**
    - **A**ctive（能動的）：「生徒の答えを否定しない」
    - **L**eading（指導的）：「３６５DAYSノートで日割りの宿題」
    - **I**nteresting（興味・関心をひく）：「説明メインの対話指導」
    - **E**ncouraging（勇気づける）：「ほめて伸ばして笑顔で帰す」
    - **K**nowledgeable（精通している）：「１日１つ感動知識、テクニック！！」
  - **フィードバック**：今回の授業で良かったこと（2〜3点）、次への改善点（2〜3点）、総評
- **共有パスワード認証**（Netlify 環境変数 + 署名付き HTTP-only Cookie）
- **PDF 保存**（A4 印刷レイアウト対応）

## Netlify デプロイ手順

1. Netlify で「Add new site」→「Import an existing project」から本リポジトリ（`overhauser0/one-on-one-lens`）を選択します。
2. ビルド設定は `netlify.toml` から自動読み込みされます（Publish directory: `public` / Functions directory: `netlify/functions`）。
3. Netlify 管理画面の **Site configuration → Environment variables** に以下を設定してデプロイします：

| 変数名 | 必須 | 説明 |
|---|---|---|
| `GEMINI_API_KEY` | 必須 | Google Gemini API キー |
| `GEMINI_MODEL` | 任意 | 使用する Gemini モデル名（未設定時は `gemini-2.5-flash`） |
| `APP_PASSWORD` | 推奨 | ログイン用共有パスワード（未設定時は `netz`。必ず変更してください） |
| `SESSION_SECRET` | 推奨 | ログインCookie署名用のランダム文字列（32文字以上を推奨） |

## iPad での利用上の注意

- iPadOS では **Safari** で開いてください（iPad 版 Chrome は OS 制約により音声文字起こしに非対応です。テキスト貼り付け分析は Chrome でも利用可能です）。
- 初回録音時にマイクの利用許可ダイアログが表示されたら「許可」を選択してください。
- 長時間の授業中は自動ロックでマイクが止まらないよう、iPad の画面をオンのままご利用ください。

## テスト実行

```bash
npm install
npm test
```

## 構成

- `public/` — フロントエンド（HTML / CSS / ES Modules）
- `netlify/functions/` — Netlify Functions（認証・AI分析）
- `netlify/functions/_shared/rubric.mjs` — ALIEK 5軸・行動回数・評価プロンプト定義
- `tests/` — 自動テスト（Node.js 標準テストランナー）
