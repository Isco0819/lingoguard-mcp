import * as fs from 'fs';
import * as path from 'path';
import { Anthropic } from '@anthropic-ai/sdk';
import * as dotenv from 'dotenv';
dotenv.config();
// License Key verification helper
export function verifyLicenseKey() {
    const licenseKey = process.env.LINGOGUARD_LICENSE_KEY;
    if (!licenseKey) {
        return {
            valid: false,
            message: "エラー: LINGOGUARD_LICENSE_KEY が環境変数に設定されていません。.env ファイルを確認してください。"
        };
    }
    // MVP format: LG-XXXX-XXXX-XXXX
    const pattern = /^LG-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
    if (!pattern.test(licenseKey)) {
        return {
            valid: false,
            message: `エラー: ライセンスキー '${licenseKey}' の形式が不正です。形式は 'LG-XXXX-XXXX-XXXX' (大文字英数字) である必要があります。`
        };
    }
    return { valid: true };
}
function flattenJson(obj, prefix = '') {
    const result = {};
    for (const key in obj) {
        if (Object.prototype.hasOwnProperty.call(obj, key)) {
            const newKey = prefix ? `${prefix}.${key}` : key;
            if (typeof obj[key] === 'object' && obj[key] !== null) {
                Object.assign(result, flattenJson(obj[key], newKey));
            }
            else {
                result[newKey] = String(obj[key]);
            }
        }
    }
    return result;
}
// Internal heuristic rule-based detection for fallback/mock mode
function runHeuristicValidation(targetFlat, referenceFlat) {
    const issues = [];
    // Track tones to check consistency
    let hasPolite = false; // です、ます、ください、ましょう、します
    let hasPlain = false; // だ、である、しろ、する、ボタン名等の体言止め除く動詞終止形
    const politeRegex = /(です|ます|ください|ましょう|します|してください)(。|！|!|\s|$)/;
    const plainImperativeRegex = /(しろ|せよ|やれ|するな|書け|押せ)(。|！|!|\s|$)/;
    for (const [key, value] of Object.entries(targetFlat)) {
        const enVal = referenceFlat ? referenceFlat[key] : undefined;
        // Rule 1: "Submit" -> "服従" (Common SaaS bad translation)
        if (value.includes('服従')) {
            issues.push({
                key,
                value,
                enValue: enVal,
                issueType: 'mistranslation',
                severity: 'high',
                originalText: '服従',
                reason: '「Submit」の直訳誤りです。ITシステムにおける「Submit」は「送信」や「登録」、「保存」と訳すべきです。「服従」はユーザーに対して極めて不適切な印象を与えます。',
                suggestion: '送信 または 登録'
            });
        }
        // Rule 2: "Save" -> "救う" (Common SaaS bad translation)
        if (value.includes('救う') || value.includes('救われました')) {
            issues.push({
                key,
                value,
                enValue: enVal,
                issueType: 'mistranslation',
                severity: 'high',
                originalText: value.includes('救われました') ? '救われました' : '救う',
                reason: '「Save」の直訳誤りです。ITシステムにおける設定等の「Save」は「保存」や「適用」と訳すべきです。「救う」は宗教的・人道的な文脈でしか使われません。',
                suggestion: '保存 または 保存されました'
            });
        }
        // Rule 3: Cancel subscription vs Dialog Cancel mixups
        // Key implies subscription cancel, but localized value is generic "キャンセル"
        if (key.toLowerCase().includes('subscription') && key.toLowerCase().includes('cancel') && value === 'キャンセル') {
            issues.push({
                key,
                value,
                enValue: enVal,
                issueType: 'tone',
                severity: 'medium',
                originalText: 'キャンセル',
                reason: '定期購読やサブスクリプションの解約（Cancel subscription）において、単なる「キャンセル（操作の取り消し）」と訳すと、ユーザーがサブスクリプションを無事解約できたのか、ダイアログ操作を取り消したのか混同します。',
                suggestion: '定期購入を解約する または サブスクリプション解約'
            });
        }
        // Key implies standard cancel, but localized value is "解約する"
        if ((key.toLowerCase().endsWith('cancel') || key.toLowerCase().includes('cancel_dialog')) && value.includes('解約')) {
            issues.push({
                key,
                value,
                enValue: enVal,
                issueType: 'mistranslation',
                severity: 'medium',
                originalText: value,
                reason: 'ダイアログやアクションの取り消し（Cancel）において、「解約する（Terminate subscription/agreement）」と翻訳されています。ユーザーが単に操作を中断したいだけなのに契約解除されると誤解するリスクがあります。',
                suggestion: 'キャンセル または 戻る'
            });
        }
        // Rule 4: Wordy potential AI translation: "〜することができます"
        if (value.includes('することができます')) {
            issues.push({
                key,
                value,
                enValue: enVal,
                issueType: 'grammar',
                severity: 'low',
                originalText: 'することができます',
                reason: '「can do ...」の冗長な直訳表現（〜することができます）です。日本語としてより自然で簡潔にするために「〜できます」に簡略化することが推奨されます。',
                suggestion: '〜できます または 〜可能'
            });
        }
        // Tone scanning (only check message/settings strings, buttons usually use nouns)
        if (!key.includes('button')) {
            if (politeRegex.test(value)) {
                hasPolite = true;
            }
            if (plainImperativeRegex.test(value)) {
                hasPlain = true;
            }
        }
    }
    // Rule 5: Mixed Tone detection across the file
    if (hasPolite && hasPlain) {
        issues.push({
            key: 'GLOBAL_CONSISTENCY',
            value: '[ファイル全体]',
            issueType: 'consistency',
            severity: 'medium',
            originalText: '敬体（です・ます）と常体・命令表現（しろ・する）の混在',
            reason: '同一の翻訳ファイル内で、丁寧な「敬体（〜します）」と、強い命令形の「常体（〜しろ）」が混在しています。プロダクトのトーン＆マナーに一貫性がありません。通常は敬体（です・ます・〜してください）に統一します。',
            suggestion: 'ファイル全体の末尾表現を「敬体（〜してください、〜します）」に統一してください。'
        });
    }
    return issues;
}
// Build Claude validation prompt
function buildClaudePrompt(targetJson, referenceJson) {
    return `あなたは世界最高峰の日本語ローカライズ・品質保証(QA)シニアエンジニアです。
グローバル向けソフトウェアやSaaSの多言語翻訳リソースファイル（日本語）を査読し、日本語話者にとって「極めて不自然な表現」「誤訳」「UI崩れの原因」「トーンの不一致」「致命的な翻訳ミス」がないかを検証してください。

以下に検証対象の日本語翻訳ファイルと、もし提供されていれば比較用のオリジナル（英語等）の翻訳ファイルを入力します。

---
【検証対象の日本語翻訳リソース】
${targetJson}

${referenceJson ? `【参考用の英語(オリジナル)翻訳リソース】\n${referenceJson}\n` : ''}
---

特に以下の「日本語ローカライズでよくある地雷」に注目してください：
1. 「Submit」を「服従」と誤訳している（ITでは「送信」「登録」「決定」等にするべき）
2. 「Save」を「救う」と誤訳している（ITでは「保存」「適用」等にするべき）
3. 「Cancel」の文脈誤認（ダイアログの「キャンセル」と、サブスクリプションの「解約」の取り違え）
4. 敬体（〜です、〜ます、〜してください）と、常体・命令形（〜しろ、〜する、〜せよ）の不自然な混在（通常は敬体、あるいは簡潔な体言止めで統一するべき）
5. 冗長な表現（例：「〜することができます」 -> 「〜できます」の方がスマート）
6. 助詞の脱落や、文脈上明らかにおかしいカタカナ語、てにをはのエラー

これらの問題を検出した場合は、必ず詳細に「問題のあるキーと翻訳値」「発生している問題の原因」「具体的な修正案」を整理してください。

検出された結果は、次のJSON配列フォーマットでのみ返してください。余計な説明テキストやマークダウンブロック(包むバックチックス等)は一切含めず、純粋なJSON配列だけを出力してください。形式エラーは許されません。

[
  {
    "key": "設定ファイルのキーパス (例: buttons.submit)",
    "value": "現在の不適切な日本語翻訳値",
    "issueType": "mistranslation | consistency | tone | grammar のいずれか",
    "severity": "high | medium | low のいずれか",
    "originalText": "問題となっている部分文字列",
    "reason": "なぜこれが問題なのか、日本語ローカライズの観点からの詳細な解説",
    "suggestion": "推奨される修正案のテキスト"
  }
]

もし何も問題が見つからない場合は、空の配列 [] を返してください。`;
}
// Format validation results into a beautiful Markdown report
function formatMarkdownReport(issues, fileName, mode, licenseStatus) {
    let md = `# 🛡️ LingoGuard 翻訳品質レポート\n\n`;
    md += `> **対象ファイル**: \`${fileName}\`  \n`;
    md += `> **解析モード**: ${mode === 'LLM' ? '🤖 Claude AI 解析 (高精度)' : '⚡ 内蔵ヒューリスティック辞書 (スタブ・高速)'}  \n`;
    md += `> **ライセンスステータス**: ${licenseStatus}  \n`;
    md += `> **検出日時**: ${new Date().toLocaleString('ja-JP')}  \n\n`;
    if (issues.length === 0) {
        md += `## 🎉 素晴らしい！問題は検出されませんでした。\n`;
        md += `このファイルの日本語ローカライズは極めて自然で、ユーザー体験を損なう問題は見つかりませんでした。\n`;
        return md;
    }
    // Summary Metrics
    const highCount = issues.filter(i => i.severity === 'high').length;
    const medCount = issues.filter(i => i.severity === 'medium').length;
    const lowCount = issues.filter(i => i.severity === 'low').length;
    md += `## 📊 検出の概要\n\n`;
    md += `合計 **${issues.length}件** のローカライズ問題が検出されました。\n\n`;
    md += `| 🔴 致命的 (High) | 🟡 警告 (Medium) | 🟢 改善推奨 (Low) |\n`;
    md += `| :---: | :---: | :---: |\n`;
    md += `| **${highCount}** | **${medCount}** | **${lowCount}** |\n\n`;
    md += `## 🔍 詳細分析結果\n\n`;
    issues.forEach((issue, index) => {
        const severityEmoji = issue.severity === 'high' ? '🔴 致命的' : issue.severity === 'medium' ? '🟡 警告' : '🟢 改善推奨';
        const typeLabel = {
            mistranslation: '誤訳 / 直訳',
            consistency: 'トーン一貫性',
            tone: '文脈トーン不一致',
            grammar: '不自然な文法・冗長'
        }[issue.issueType];
        md += `### ${index + 1}. \`${issue.key}\` (${severityEmoji})\n\n`;
        md += `- **現在の翻訳**: \`${issue.value}\` ${issue.enValue ? `(原文: \`${issue.enValue}\`)` : ''}\n`;
        md += `- **カテゴリ**: ${typeLabel}\n`;
        md += `- **指摘箇所**: \`${issue.originalText}\`\n\n`;
        md += `#### 💡 原因と影響\n`;
        md += `${issue.reason}\n\n`;
        md += `#### ✅ 修正案\n`;
        md += `\`\`\`diff\n`;
        md += `- ${issue.value}\n`;
        md += `+ ${issue.suggestion}\n`;
        md += `\`\`\`\n\n`;
        md += `---\n\n`;
    });
    md += `### 💡 LingoGuard からのアドバイス\n`;
    md += `1. **一貫性の維持**: ボタンやフォーム要素は極力「送信」「保存」などのシンプルな体言止めにするか、「登録する」などの「〜する」形式で統一してください。\n`;
    md += `2. **コンテキストの提供**: 翻訳キー名（\`cancel_subscription\`等）に文脈情報（定期購入の解約）を明確に含めることで、翻訳AIや翻訳ベンダーの誤解を防げます。\n`;
    if (mode === 'HEURISTIC') {
        md += `3. **Claude AIによるさらなる分析**: 現在はAPIキーが未設定のため、基本的なローカライズ辞書のみで稼働しています。環境変数 \`ANTHROPIC_API_KEY\` を設定すると、文脈を踏まえたディープな文法・ニュアンスチェックが可能になります。\n`;
    }
    return md;
}
// Main execution function
export async function validateTranslations(filePath, referenceFilePath) {
    // 1. License: 無料版(内蔵辞書ヒューリスティック)は誰でも使える＝信頼の入口。
    //    Proライセンスがあれば Claude AI による深掘り解析を解放する（フリーミアム）。
    const licenseCheck = verifyLicenseKey();
    const isPro = licenseCheck.valid;
    const licenseStatus = isPro
        ? "✅ Pro（Claude AI 深掘り解析 有効）"
        : "🆓 Free（内蔵辞書のヒューリスティック検出）";
    // 2. Load target translation file
    const absolutePath = path.resolve(filePath);
    if (!fs.existsSync(absolutePath)) {
        return `# 🛡️ LingoGuard エラー\n\nファイルが見つかりません: \`${filePath}\` (絶対パス: \`${absolutePath}\`)`;
    }
    let targetContentRaw;
    let targetObj;
    try {
        targetContentRaw = fs.readFileSync(absolutePath, 'utf-8');
        targetObj = JSON.parse(targetContentRaw);
    }
    catch (err) {
        return `# 🛡️ LingoGuard エラー\n\n翻訳ファイルのパースに失敗しました。JSONフォーマットが正しいか確認してください。\nエラー内容: \`${err.message}\``;
    }
    // 3. Load reference translation file if exists
    let referenceContentRaw = undefined;
    let referenceObj = undefined;
    if (referenceFilePath) {
        const absRefPath = path.resolve(referenceFilePath);
        if (fs.existsSync(absRefPath)) {
            try {
                referenceContentRaw = fs.readFileSync(absRefPath, 'utf-8');
                referenceObj = JSON.parse(referenceContentRaw);
            }
            catch (err) {
                // Log error internally but proceed without reference
            }
        }
    }
    // Flatten both files to search easier
    const targetFlat = flattenJson(targetObj);
    const referenceFlat = referenceObj ? flattenJson(referenceObj) : undefined;
    // 4. Decide Engine: Pro(有効ライセンス)なら Claude AI 深掘り、それ以外は Free(ヒューリスティック)
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (isPro && apiKey && apiKey.trim() !== '' && !apiKey.startsWith('your_')) {
        // LLM mode using Anthropic Claude SDK
        try {
            const anthropic = new Anthropic({ apiKey });
            const prompt = buildClaudePrompt(targetContentRaw, referenceContentRaw);
            const response = await anthropic.messages.create({
                model: 'claude-3-5-sonnet-20240620',
                max_tokens: 4000,
                temperature: 0.0,
                messages: [
                    { role: 'user', content: prompt }
                ]
            });
            const responseText = response.content[0].type === 'text' ? response.content[0].text : '';
            // Clean potential JSON markdown blocks
            const cleanJson = responseText.replace(/```json/g, '').replace(/```/g, '').trim();
            const parsedIssues = JSON.parse(cleanJson);
            return formatMarkdownReport(parsedIssues, path.basename(filePath), 'LLM', licenseStatus);
        }
        catch (err) {
            // If LLM fails, log it internally and fallback gracefully to Heuristics!
            const fallbackIssues = runHeuristicValidation(targetFlat, referenceFlat);
            return formatMarkdownReport(fallbackIssues, path.basename(filePath), 'HEURISTIC', `${licenseStatus} (Claude API エラーによりヒューリスティックにフォールバックしました: ${err.message})`);
        }
    }
    else {
        // Heuristic mode (fallback/mock)
        const issues = runHeuristicValidation(targetFlat, referenceFlat);
        return formatMarkdownReport(issues, path.basename(filePath), 'HEURISTIC', licenseStatus);
    }
}
