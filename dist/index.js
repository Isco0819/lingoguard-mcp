#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema, } from '@modelcontextprotocol/sdk/types.js';
import { validateTranslations } from './detector.js';
// Setup MCP Server
const server = new Server({
    name: 'lingoguard-mcp',
    version: '0.1.0',
}, {
    capabilities: {
        tools: {},
    },
});
// Define tools
server.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
        tools: [
            {
                name: 'validate_translations',
                description: '多言語翻訳ファイル（json）を読み、UI崩れ・不自然な機械翻訳・文脈不整合（特に日本語の誤訳）を検出して、「問題箇所 / 原因 / 修正案」をMarkdown形式で返します。',
                inputSchema: {
                    type: 'object',
                    properties: {
                        filePath: {
                            type: 'string',
                            description: '検証対象となる多言語翻訳ファイル（例: examples/ja.json）への相対または絶対パス',
                        },
                        referenceFilePath: {
                            type: 'string',
                            description: '（オプション）オリジナル/英語等の比較対象の翻訳ファイルへの相対または絶対パス（例: examples/en.json）',
                        },
                    },
                    required: ['filePath'],
                },
            },
        ],
    };
});
// Handle tool execution
server.setRequestHandler(CallToolRequestSchema, async (request) => {
    if (request.params.name === 'validate_translations') {
        const { filePath, referenceFilePath } = request.params.arguments;
        try {
            const markdownResult = await validateTranslations(filePath, referenceFilePath);
            return {
                content: [
                    {
                        type: 'text',
                        text: markdownResult,
                    },
                ],
            };
        }
        catch (err) {
            return {
                content: [
                    {
                        type: 'text',
                        text: `翻訳の検証中にエラーが発生しました: ${err.message}`,
                    },
                ],
                isError: true,
            };
        }
    }
    throw new Error(`Tool not found: ${request.params.name}`);
});
// Main routine: Choose CLI mode or MCP Server mode
async function main() {
    const args = process.argv.slice(2);
    // If arguments are provided, or --help/--version is specified, run in CLI mode
    const isHelp = args.includes('--help') || args.includes('-h');
    const isVersion = args.includes('--version') || args.includes('-v');
    const hasFileArg = args.length > 0 && !args[0].startsWith('-');
    if (isHelp) {
        console.log(`🛡️ LingoGuard MCP & CLI - 日本語ローカライズ品質バリデーター`);
        console.log(`\n使用方法 (CLIモード):`);
        console.log(`  npx lingoguard-mcp <検証ファイルパス> [参考英語ファイルパス]`);
        console.log(`  node dist/index.js <検証ファイルパス> [参考英語ファイルパス]`);
        console.log(`\n使用方法 (MCPサーバーモード):`);
        console.log(`  引数を指定せずに起動すると、CursorやClaude Desktopと連携可能なstdio形式のMCPサーバーとして起動します。`);
        console.log(`\nオプション:`);
        console.log(`  -h, --help     ヘルプを表示`);
        console.log(`  -v, --version  バージョンを表示`);
        process.exit(0);
    }
    if (isVersion) {
        console.log(`lingoguard-mcp v0.1.0`);
        process.exit(0);
    }
    if (hasFileArg) {
        // CLI Execution Mode
        const filePath = args[0];
        const referenceFilePath = args[1]; // Optional second argument
        console.error(`🔍 LingoGuard CLI: 日本語ローカライズ品質を検証しています...`);
        console.error(`📁 対象ファイル: ${filePath}`);
        if (referenceFilePath) {
            console.error(`📁 比較用ファイル: ${referenceFilePath}`);
        }
        console.error(`--------------------------------------------------\n`);
        try {
            const markdownResult = await validateTranslations(filePath, referenceFilePath);
            console.log(markdownResult);
            process.exit(0);
        }
        catch (err) {
            console.error(`🔴 実行エラー: ${err.message}`);
            process.exit(1);
        }
    }
    else {
        // MCP Server stdio mode
        // In stdio mode, logs must go to stderr to prevent breaking the MCP protocol JSON messages on stdout.
        console.error('LingoGuard MCP Server starting up...');
        try {
            const transport = new StdioServerTransport();
            await server.connect(transport);
            console.error('LingoGuard MCP Server successfully connected and running on stdio');
        }
        catch (error) {
            console.error(`LingoGuard MCP Server initialization failed: ${error.message}`);
            process.exit(1);
        }
    }
}
main().catch((err) => {
    console.error('致命的なエラー:', err);
    process.exit(1);
});
