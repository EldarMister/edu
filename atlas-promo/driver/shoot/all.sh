#!/bin/sh
# Вся съёмка обучения в три потока:  sh driver/shoot/all.sh <папка>
S=$1
node driver/shoot/shoot.mjs $S 8510 home,offer,pickup,start,nextoff,parcel,settings 2.4 > $S/shoot-a.log 2>&1 &
sleep 3; node driver/shoot/shoot.mjs $S 8530 next,arrive,stop,parcelget,cancel,profile 2.4 > $S/shoot-b.log 2>&1 &
sleep 3; node driver/shoot/shoot.mjs $S 8550 money,need,skip,finish,nextdone,nextpause,parcelgive,offline 2.4 > $S/shoot-c.log 2>&1 &
wait
node driver/film/jumps.mjs $S
