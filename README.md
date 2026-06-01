# 🛡️ LingoGuard MCP (LingoGuard)

LingoGuard MCP は、多言語翻訳リソースファイル（`*.json` 等）を検証し、海外製ソフトウェアやグローバルSaaSが日本語ローカライズで陥りがちな誤訳、UI崩れの原因、不自然な機械翻訳、および文脈の不整合を自動検出するMCPサーバー ＆ CLIツールです。

Cursor や Claude Desktop 等のAIエージェントからMCPツールとして呼び出すことができ、コード修正と並行して日本語ローカライズのクオリティを劇的に向上させます。

---

## ✨ 主な機能

- **日本語ローカライズ地雷の検出 (内蔵辞書)**: 
  - `Submit` ➔ `服従` などのITシステムに不適切な翻訳の検出
  - `Save` ➔ `救う` や `救われました` などの直訳誤りの検出
  - `Cancel` の文脈誤認（汎用キャンセルの「解約する」化、またはサブスク解約の単なる「キャンセル」化）
  - 同一ファイル内における敬体（です・ます）と常体・命令形（しろ・する）の表記揺れの検出
  - `〜することができます`（can do ...）などの冗長な機械翻訳の検出
- **Claude AI による高度な文脈チェック (ハイブリッド構成)**:
  - `ANTHROPIC_API_KEY` を設定することで、Claude API を用いたディープなニュアンス解析・自然な代替案の提示が可能になります。
  - APIキーが設定されていない場合や通信エラー時には、自動で超高速な**内蔵ヒューリスティック辞書**にフォールバックして動作するため、インターネットに接続できない環境やキー未設定時でも完全に動作します。
- **2つの起動方法**:
  - **CLI モード**: 開発環境からコマンド1つで直接翻訳ファイルをチェックし、美しいMarkdownレポートを即座に出力します。
  - **MCP サーバーモード**: Cursor や Cline などのAIエージェントと接続し、AIエージェントが自動で翻訳を検証できるようにします。

---

## 🚀 動作環境・技術スタック

- **Runtime**: Node.js (ESM)
- **Language**: TypeScript (ES2022 / NodeNext)
- **SDK**: `@modelcontextprotocol/sdk` (MCP公式SDK)
- **API 中継**: `@anthropic-ai/sdk` (Claude API)
- **課金ライセンス検証**: Lemon Squeezy サブスクリプションキー (`LG-XXXX-XXXX-XXXX` 形式の簡易有効性チェック)

---

## 📦 インストール ＆ セットアップ手順

### 1. 依存関係のインストールとビルド

```bash
# プロジェクトディレクトリに移動
cd /Users/shigeyamakensei/claude-company/incubator/lingoguard-mcp

# 依存関係をインストール
npm install

# TypeScriptのコンパイルと実行権限の付与
npm run build
```

### 2. 環境変数の設定

`.env.example` をコピーして `.env` ファイルを作成し、必要な情報を書き込みます。（※すでにデフォルトでモック用ライセンスキーが設定された `.env` が作成されています）

```bash
cp .env.example .env
```

`.env` の記述内容:
```ini
# Anthropic Claude APIキー (オプション)
# 設定するとClaude AIによる高品質な自然言語解析が行われます。空にすると内蔵辞書で高速処理します。
ANTHROPIC_API_KEY=your_actual_anthropic_api_key

# LingoGuard ライセンスキー (必須)
# MVPでは `LG-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}` 形式を有効として扱います。
LINGOGUARD_LICENSE_KEY=LG-SUB9-MONY-2026
```

---

## 🛠️ 使用方法

### 1. CLI モードでの実行

コマンドラインから直接翻訳ファイルをテストできます。

```bash
# サンプル翻訳ファイルを検証 (日本語ファイルのみ指定)
node dist/index.js examples/ja.json

# (推奨) 原文(英語等)のファイルを比較対象として指定すると、より高精度に検証できます
node dist/index.js examples/ja.json examples/en.json
```

**実行結果 (Markdownレポート)**:
ターミナルに検出数サマリー、各キーの問題箇所、発生原因、および `diff` 形式での美しい修正案が日本語で出力されます。

---

### 2. MCP サーバーとしての設定と連携

LingoGuard を Cursor や Claude Desktop などのエージェントツールとして連携させます。

#### A. Cursor での登録手順
1. Cursor の設定画面（`Settings` > `Features` > `MCP`）を開きます。
2. **`+ Add New MCP Server`** をクリックします。
3. 以下の内容を入力します：
   - **Name**: `lingoguard`
   - **Type**: `command`
   - **Command**: `node /Users/shigeyamakensei/claude-company/incubator/lingoguard-mcp/dist/index.js`
4. `Save` をクリックします。

#### B. Claude Desktop での登録手順
Claude Desktop の設定ファイル（Mac OS の場合は `~/Library/Application Support/Claude/claude_desktop_config.json`）に以下を追記します。

```json
{
  "mcpServers": {
    "lingoguard-mcp": {
      "command": "node",
      "args": [
        "/Users/shigeyamakensei/claude-company/incubator/lingoguard-mcp/dist/index.js"
      ],
      "env": {
        "LINGOGUARD_LICENSE_KEY": "LG-SUB9-MONY-2026",
        "ANTHROPIC_API_KEY": "（任意）あなたのClaude APIキー"
      }
    }
  }
}
```

---

## 🧩 提供されるMCPツール

### `validate_translations`

多言語翻訳ファイル（json）を検証し、日本語ローカライズのクオリティを診断します。

**引数 (Schema)**:
- `filePath` (string, **必須**): 検証したい翻訳ファイルへの絶対パスまたは相対パス（例: `examples/ja.json`）
- `referenceFilePath` (string, *任意*): 原文（英語など）が書かれた比較用ファイルのパス（例: `examples/en.json`）

**返り値**:
Markdown形式で整形された診断サマリー、詳細分析表、修正差分(`diff`)、および改善アドバイス。

---

## 🔒 ライセンスと収益化モデル

LingoGuard は Lemon Squeezy による月額サブスクリプション（$9/月）形式で提供されます。
ライセンスキー `LINGOGUARD_LICENSE_KEY` は起動時に自動検証されます。MVPバージョンでは、形式チェック（`LG-XXXX-XXXX-XXXX`）のみを行う簡易バリデーションをローカルで実施します。
ライセンスキーの決済本接続やリモート検証は、今後の本番アップデートでリリース予定です。
