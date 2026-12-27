#!/bin/sh
# Вся съёмка обучения официантов в три потока:  sh shoot/all.sh <папка>
S=$1
node shoot/shoot.mjs $S 8510 login,tables,order,size,weight,extras,set,cart > $S/shoot-a.log 2>&1 &
sleep 3; node shoot/shoot.mjs $S 8550 more,guests,offline,ready,reject,qr,dish,pack,carry,many,edit,cancel > $S/shoot-b.log 2>&1 &
sleep 3; node shoot/shoot.mjs $S 8590 ask,pencil,join,bill,pay,cash,mixed,split,register,closed,refund,radio,cabinet,finish > $S/shoot-c.log 2>&1 &
wait
node film/jumps.mjs $S; grep -h "ОШИБКА\|опоздания\|без ответа" $S/shoot-[abc].log
