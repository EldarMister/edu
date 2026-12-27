#!/bin/sh
# Листы для просмотра готового ролика:  sh lib/review.sh ролик.mp4 папка с_какой по_какую шаг ширина колонок
FF=$(node -e "console.log(require('@ffmpeg-installer/ffmpeg').path)")
"$FF" -v error -y -ss "$3" -to "$4" -i "$1" -vf "fps=1/$5,scale=$6:-2,tile=$7" -frames:v 1 "$2"
