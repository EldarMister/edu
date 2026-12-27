# Сборка с малым расходом памяти: рядом могут идти другие тяжёлые задачи.
GOMAXPROCS=3 NODE_OPTIONS=--max-old-space-size=1200 node "$(dirname "$0")/build.mjs" "$@"
