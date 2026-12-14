#!/bin/bash
# 把 Gemini API 金鑰存到你電腦上（不在專案資料夾裡、不會被 git 追蹤）。金鑰由你自己在這個終端機貼上，輸入時不會顯示。
set -e
DIR="$HOME/.config/tomicago"; FILE="$DIR/gemini.env"
mkdir -p "$DIR"
printf '請貼上你的 Gemini API 金鑰（輸入時不會顯示），然後按 Enter：'
read -rs KEY; echo
if [ -z "$KEY" ]; then echo "沒有輸入，已取消。"; exit 1; fi
umask 077
printf 'GEMINI_API_KEY=%s\n' "$KEY" > "$FILE"
chmod 600 "$FILE"
echo "✅ 已存到 $FILE（只有你的帳號讀得到）。可以關掉這個視窗了。"
