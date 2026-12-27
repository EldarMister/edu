#!/bin/sh
# Чистовой рендер обучения двумя кусками подряд по времени:  sh driver/film/render.sh <папка> tall|wide <порт>
S=$1; L=$2; P=$3; FF=$(node -e "console.log(require('@ffmpeg-installer/ffmpeg').path)")
node film/render.mjs $S видео $S/drv-$L-1.mp4 --lesson --layout $L --fps 30 --samples 8 --from 0 --to 148 --threads 2 --crf 17 --port $P > $S/drv-$L-1.log 2>&1 &
sleep 4; node film/render.mjs $S видео $S/drv-$L-2.mp4 --lesson --layout $L --fps 30 --samples 8 --from 148 --threads 2 --crf 17 --port $((P+20)) > $S/drv-$L-2.log 2>&1 &
wait
printf "file 'drv-$L-1.mp4'\nfile 'drv-$L-2.mp4'\n" > $S/drv-$L.txt
"$FF" -v error -y -f concat -safe 0 -i $S/drv-$L.txt -c copy $S/drv-$L.mp4 && echo "готово $L"
