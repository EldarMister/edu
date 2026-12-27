#!/bin/sh
# Чистовой рендер двумя кусками одновременно:  sh film/render.sh <папка> tall|wide <порт> [без-подписей]
S=$1; L=$2; P=$3; HERE=$(pwd); CAP=--captions; [ "$4" = "без-подписей" ] && CAP=
cd ../atlas-promo; FF=$(node -e "console.log(require('@ffmpeg-installer/ffmpeg').path)")
part() { node film/render.mjs $S видео $S/waiter-$L-$1.mp4 --project "$HERE" $CAP --layout $L --fps 30 --samples 8 --from $2 $3 --threads 2 --crf 17 --port $4 > $S/waiter-$L-$1.log 2>&1; }
part 1 0 "--to 192" $P & sleep 4; part 2 192 "" $((P+20)) & wait
printf "file 'waiter-$L-1.mp4'\nfile 'waiter-$L-2.mp4'\n" > $S/waiter-$L.txt
"$FF" -v error -y -f concat -safe 0 -i $S/waiter-$L.txt -c copy $S/waiter-$L.mp4 && echo "готово $L"
