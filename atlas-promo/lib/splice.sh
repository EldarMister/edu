#!/bin/sh
# Заменить кусок ролика без пережатия остального:  sh lib/splice.sh ролик.mp4 кусок.mp4 с по итог.mp4   («с» и «по» — опорные кадры ролика)
FF=$(node -e "console.log(require('@ffmpeg-installer/ffmpeg').path)"); D=$(mktemp -d)
"$FF" -v error -y -i "$1" -map 0:v -c copy -f segment -segment_times "$3,$4" -segment_time_delta 0.005 -reset_timestamps 1 -segment_format mpegts "$D/%d.ts"
"$FF" -v error -y -i "$2" -c copy -f mpegts "$D/new.ts"
printf "file '0.ts'\nfile 'new.ts'\nfile '2.ts'\n" > "$D/list.txt"
"$FF" -v error -y -f concat -safe 0 -i "$(cygpath -m "$D/list.txt" 2>/dev/null || echo "$D/list.txt")" -c copy "$5"; rm -r "$D"
