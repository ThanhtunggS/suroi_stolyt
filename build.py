#!/usr/bin/env python3
"""
Zero-dependency bundler for Suroi Aim Assist.
Concatenates ES modules in dependency order, strips module import/export keywords,
wraps in an IIFE, and produces:
- suroi_aim_assist.js (for Chrome Extension, MAIN world)
- suroi_aim_assist.user.js (for Tampermonkey Userscript)
"""

import sys
import os
import shutil
import re
from pathlib import Path

# Prevent Python from creating __pycache__ folders which break Chrome unpacked extension loading
sys.dont_write_bytecode = True

ROOT_DIR = Path(__file__).resolve().parent

MODULE_ORDER = [
    # 1. Guards and Polyfills
    "src/guards.js",
    # 2. Math & Geometry
    "src/math/geometry.js",
    "src/math/hitboxes.js",
    # 3. Config & State
    "src/config/config.js",
    "src/core/state.js",
    # 4. Weapons & Hooks & Network
    "src/data/weapons.js",
    "src/core/hooks.js",
    "src/core/websocket.js",
    "src/core/kinematics.js",
    "src/core/obstacles.js",
    # 5. Ballistics & Ricochet Engine
    "src/ballistics/intercept.js",
    "src/ricochet/segments.js",
    "src/ricochet/analytical.js",
    "src/ricochet/sectorSweep.js",
    "src/ricochet/predictor.js",
    # 6. Aim & Input Synchronization
    "src/aim/smoothing.js",
    "src/aim/inputSync.js",
    "src/aim/controller.js",
    "src/aim/autoFire.js",
    "src/aim/fullAssist.js",
    "src/aim/enemySight.js",
    # 6b. All Automatic Autonomous AI
    "src/ai/sense.js",
    "src/ai/worldMemory.js",
    "src/ai/utilityScale.js",
    "src/ai/priorityMatrix.js",
    "src/ai/tourPlanner.js",
    "src/ai/navigator.js",
    "src/ai/movementController.js",
    "src/ai/actionController.js",
    "src/ai/brain.js",
    "src/ai/emote.js",
    # 7. Rendering & Visual Overlays
    "src/render/canvas.js",
    "src/render/trajectory.js",
    "src/render/ricochetVisuals.js",
    "src/render/grenadeVisuals.js",
    "src/render/autoFireVisuals.js",
    "src/render/fullAssistVisuals.js",
    "src/render/allAutoVisuals.js",
    "src/render/enemySightVisuals.js",
    "src/render/targetVisuals.js",
    "src/render/radar.js",
    # 8. UI & Hotkeys
    "src/loot/autoLoot.js",
    "src/ui/telemetry.js",
    "src/ui/autoReload.js",
    "src/ui/hud.js",
    "src/ui/hotkeys.js",
    # 9. Scanner & Main Entry
    "src/scanner.js",
    "src/index.js",
]

HEADLESS_MODULE_ORDER = [
    "src/math/geometry.js",
    "src/math/hitboxes.js",
    "src/config/config.js",
    "src/core/state.js",
    "src/data/weapons.js",
    "src/core/kinematics.js",
    "src/core/obstacles.js",
    "src/ballistics/intercept.js",
    "src/ricochet/segments.js",
    "src/ricochet/analytical.js",
    "src/ricochet/sectorSweep.js",
    "src/ricochet/predictor.js",
    "src/aim/autoFire.js",
    "src/aim/fullAssist.js",
    "src/aim/enemySight.js",
    "src/ai/sense.js",
    "src/ai/worldMemory.js",
    "src/ai/utilityScale.js",
    "src/ai/priorityMatrix.js",
    "src/ai/tourPlanner.js",
    "src/ai/navigator.js",
    "src/ai/movementController.js",
    "src/ai/actionController.js",
    "src/ai/brain.js",
    "src/ai/emote.js",
]

USERSCRIPT_HEADER = """// ==UserScript==
// @name         StolyT Suroi
// @namespace    https://suroi.io/
// @version      1.4.0
// @description  Play and feel it
// @author       Antigravity
// @match        https://suroi.io/*
// @match        http://localhost:*/*
// @match        http://127.0.0.1:*/*
// @run-at       document-start
// @grant        none
// ==/UserScript==
"""

BANNER = """/**
 * StolyT Suroi
 * Standalone Client Extension Engine
 *
 * Generated automatically from modular ES source code in src/
 * Build tool: build.py
 */
"""

IIFE_HEAD = """(function () {
  'use strict';

  // Prevent multiple injections
  if (typeof window !== 'undefined') {
    if (window.__SUROI_AIM_ASSIST_LOADED__) return;
    window.__SUROI_AIM_ASSIST_LOADED__ = true;
  }
"""

IIFE_TAIL = """})();
"""

def clean_module_code(code: str, module_rel_path: str) -> str:
    """Strips imports and exports from an ES module."""
    # 1. Remove multiline and single-line import statements:
    # e.g.: import { a, b } from './path.js';
    code = re.sub(
        r'import\s+(?:\{[^}]*\}|[a-zA-Z0-9_$*,\s]+?)\s*from\s*[\'"][^\'"]+[\'"];?\s*',
        '',
        code,
        flags=re.MULTILINE | re.DOTALL
    )
    # e.g.: import './path.js';
    code = re.sub(
        r'import\s*[\'"][^\'"]+[\'"];?\s*',
        '',
        code,
        flags=re.MULTILINE
    )

    # 2. Strip export declarations:
    # export function foo -> function foo
    # export async function foo -> async function foo
    # export const foo -> const foo
    # export let foo -> let foo
    # export var foo -> var foo
    code = re.sub(
        r'^\s*export\s+(function|async\s+function|const|let|var)\b',
        r'\1',
        code,
        flags=re.MULTILINE
    )

    # 3. Strip any standalone export default or export { ... }
    code = re.sub(
        r'^\s*export\s*\{[^}]*\};?\s*$',
        '',
        code,
        flags=re.MULTILINE
    )

    # Indent lines by 2 spaces for beautiful clean formatting inside IIFE
    lines = code.splitlines()
    indented_lines = []
    for line in lines:
        if line.strip():
            indented_lines.append('  ' + line)
        else:
            indented_lines.append('')

    return '\n'.join(indented_lines)

def check_syntax_balance(content: str, filename: str):
    """Verifies that all braces, brackets, and parentheses are balanced."""
    stack = []
    pairs = {'}': '{', ']': '[', ')': '('}
    lines = content.splitlines()
    
    # Simple lexical scan avoiding string literals and comments
    in_single_quote = False
    in_double_quote = False
    in_backtick = False
    in_line_comment = False
    in_block_comment = False
    escape = False

    counts = {'{': 0, '}': 0, '(': 0, ')': 0, '[': 0, ']': 0}

    for line_num, line in enumerate(lines, 1):
        in_line_comment = False
        i = 0
        while i < len(line):
            ch = line[i]
            nxt = line[i + 1] if i + 1 < len(line) else ''

            if in_line_comment:
                break
            if in_block_comment:
                if ch == '*' and nxt == '/':
                    in_block_comment = False
                    i += 1
                i += 1
                continue
            if in_single_quote:
                if escape:
                    escape = False
                elif ch == '\\':
                    escape = True
                elif ch == "'":
                    in_single_quote = False
                i += 1
                continue
            if in_double_quote:
                if escape:
                    escape = False
                elif ch == '\\':
                    escape = True
                elif ch == '"':
                    in_double_quote = False
                i += 1
                continue
            if in_backtick:
                if escape:
                    escape = False
                elif ch == '\\':
                    escape = True
                elif ch == '`':
                    in_backtick = False
                i += 1
                continue

            # Outside strings & comments
            if ch == '/' and nxt == '/':
                in_line_comment = True
                break
            if ch == '/' and nxt == '*':
                in_block_comment = True
                i += 1
                i += 1
                continue
            if ch == "'":
                in_single_quote = True
            elif ch == '"':
                in_double_quote = True
            elif ch == '`':
                in_backtick = True
            elif ch in '{[(':
                stack.append((ch, line_num, i + 1))
                counts[ch] += 1
            elif ch in '}])':
                counts[ch] += 1
                if not stack:
                    print(f"Error in {filename}: Unmatched '{ch}' at line {line_num}:{i + 1}")
                    return False
                top, t_line, t_col = stack.pop()
                if pairs[ch] != top:
                    print(f"Error in {filename}: Mismatched '{ch}' at line {line_num}:{i + 1}, expected closing for '{top}' from line {t_line}:{t_col}")
                    return False
            i += 1

    if stack:
        top, t_line, t_col = stack[-1]
        print(f"Error in {filename}: Unclosed '{top}' from line {t_line}:{t_col}")
        return False

    print(f"Syntax Balance for {filename}: OK ({{}}: {counts['{']}, (): {counts['(']}, []: {counts['[']})")
    return True

HEADLESS_BANNER = """/**
 * Suroi Shared AI Core Factory (Auto-generated by build.py)
 * Wraps the exact AI, navigation, ballistics, and ricochet logic used by the browser extension
 * inside an isolated per-bot factory for local headless testing.
 */
"""

HEADLESS_FACTORY_HEAD = """export function createBotAIInstance(env = {}) {
  const window = env.window || {};
  const document = env.document || {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => []
  };
  const localStorage = env.localStorage || {
    getItem: () => null,
    setItem: () => {}
  };
  const playerRegistry = env.playerRegistry || new Set();
  const obstacleRegistry = env.obstacleRegistry || new Set();
  const lootRegistry = env.lootRegistry || new Set();
  const buildingRegistry = env.buildingRegistry || new Set();
  const projectileRegistry = env.projectileRegistry || new Set();
  function getInputManager() {
    return env.inputManager || window.InputManager || null;
  }
"""

HEADLESS_FACTORY_TAIL = """
  return {
    state,
    config,
    setCombatMode,
    registries: {
      playerRegistry,
      obstacleRegistry,
      lootRegistry,
      buildingRegistry,
      projectileRegistry
    },
    updateAllAutomaticTargeting,
    updateAllAutomaticActions,
    disengageAllAutomatic,
    updateEnemyGunSightsAndAutoEvade,
    updateRicochetPrediction,
    updateEntityVelocity,
    aiReadSelfSense,
    navResetState
  };
}
"""

def bundle():
    print("=" * 60)
    print("Suroi Aim Assist - Industrial Modular Bundler")
    print("=" * 60)

    module_blocks = []
    total_src_lines = 0

    for rel_path in MODULE_ORDER:
        file_path = ROOT_DIR / rel_path
        if not file_path.exists():
            print(f"Error: Missing module file: {file_path}")
            sys.exit(1)

        raw_code = file_path.read_text(encoding="utf-8")
        src_line_count = len(raw_code.splitlines())
        total_src_lines += src_line_count

        cleaned = clean_module_code(raw_code, rel_path)
        header = f"\n  // ==========================================================\n  // MODULE: {rel_path}\n  // ==========================================================\n"
        module_blocks.append(header + cleaned)
        print(f"  + Bundled {rel_path:<32} ({src_line_count:>4} lines)")

    inner_body = "\n".join(module_blocks)
    extension_bundle = BANNER + "\n" + IIFE_HEAD + inner_body + "\n" + IIFE_TAIL
    userscript_bundle = USERSCRIPT_HEADER + "\n" + BANNER + "\n" + IIFE_HEAD + inner_body + "\n" + IIFE_TAIL

    # Write Extension distribution file
    ext_file = ROOT_DIR / "suroi_aim_assist.js"
    ext_file.write_text(extension_bundle, encoding="utf-8")
    ext_lines = len(extension_bundle.splitlines())
    print(f"\nCreated Extension Target: {ext_file.name} ({ext_lines} lines, {ext_file.stat().st_size:,} bytes)")

    # Write Userscript distribution file
    usr_file = ROOT_DIR / "suroi_aim_assist.user.js"
    usr_file.write_text(userscript_bundle, encoding="utf-8")
    usr_lines = len(userscript_bundle.splitlines())
    print(f"Created Userscript Target: {usr_file.name} ({usr_lines} lines, {usr_file.stat().st_size:,} bytes)")

    # Write Headless Shared AI Core Factory ES module
    headless_blocks = []
    for rel_path in HEADLESS_MODULE_ORDER:
        file_path = ROOT_DIR / rel_path
        if not file_path.exists():
            print(f"Error: Missing headless module file: {file_path}")
            sys.exit(1)
        raw_code = file_path.read_text(encoding="utf-8")
        cleaned = clean_module_code(raw_code, rel_path)
        header = f"\n  // ==========================================================\n  // MODULE: {rel_path}\n  // ==========================================================\n"
        headless_blocks.append(header + cleaned)

    headless_bundle = (
        HEADLESS_BANNER
        + "\n"
        + HEADLESS_FACTORY_HEAD
        + "\n".join(headless_blocks)
        + "\n"
        + HEADLESS_FACTORY_TAIL
    )
    headless_dir = ROOT_DIR / "headless"
    headless_dir.mkdir(parents=True, exist_ok=True)
    headless_file = headless_dir / "ai_core_bundle.mjs"
    headless_file.write_text(headless_bundle, encoding="utf-8")
    headless_lines = len(headless_bundle.splitlines())
    print(f"Created Headless AI Core Target: headless/{headless_file.name} ({headless_lines} lines, {headless_file.stat().st_size:,} bytes)")

    # Syntax balance validation
    print("\nValidating Syntax Tree Balance...")
    valid_ext = check_syntax_balance(extension_bundle, "suroi_aim_assist.js")
    valid_usr = check_syntax_balance(userscript_bundle, "suroi_aim_assist.user.js")
    valid_hdl = check_syntax_balance(headless_bundle, "headless/ai_core_bundle.mjs")

    if not (valid_ext and valid_usr and valid_hdl):
        print("\nBuild completed with validation warnings.")
        sys.exit(1)

    # Automatically sweep any __pycache__ folders to keep Chrome extension valid
    for pycache in ROOT_DIR.rglob("__pycache__"):
        try:
            shutil.rmtree(pycache, ignore_errors=True)
        except Exception:
            pass

    print("\nSUCCESS: All targets built and validated successfully.")
    print(f"Total source lines across {len(MODULE_ORDER)} modules: {total_src_lines}")
    print("=" * 60)

if __name__ == "__main__":
    bundle()
