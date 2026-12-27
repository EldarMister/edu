# Сборка с малым расходом памяти: рядом могут идти другие тяжёлые задачи.
GOMAXPROCS=2 GOGC=25 GOMEMLIMIT=700MiB NODE_OPTIONS=--max-old-space-size=600 node "$(dirname "$0")/build.mjs" "$@"
