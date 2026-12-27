#!/bin/sh
# Картинка + звук → готовый MP4:  sh lib/join.sh картинка.mp4 звук.wav ролик.mp4
FF=$(node -e "console.log(require('@ffmpeg-installer/ffmpeg').path)")
"$FF" -v error -y -i "$1" -i "$2" -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k -movflags +faststart -map_metadata -1 "$3"
