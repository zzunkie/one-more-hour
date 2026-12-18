#!/bin/zsh
# 집계구 단위 서울 생활인구(내국인, OA-14979)를 달마다 받아 54개 동, 4·15·16·18·19·22시만 남깁니다. 압축 파일은 다 읽은 뒤 지웁니다.
set -e
HERE=${0:A:h}; RAW=$HERE/../data/raw/agg; OUT=$HERE/cache/agg54
mkdir -p "$RAW" "$OUT"
for ym in "$@"; do
  seq=${ym:2:4}
  [[ -s "$OUT/$ym.csv" ]] && continue
  [[ -s "$RAW/agg_$ym.zip" ]] || curl -s -L -X POST "https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do?&useCache=false" \
    --data-urlencode "infId=OA-14979" --data-urlencode "seq=$seq" --data-urlencode "infSeq=1" --data-urlencode "seqNo=" -o "$RAW/agg_$ym.zip"
  unzip -p "$RAW/agg_$ym.zip" | LC_ALL=C awk -F'","' -v L="$HERE/cache/dongs54.txt" 'BEGIN{while((getline s < L)>0){gsub(/[,"]/,"",s); D[s]=1}} ($3 in D){h=$2; if(h=="04"||h=="15"||h=="16"||h=="18"||h=="19"||h=="22"){gsub(/"/,"",$1); print $1","h","$3","$4","$5}}' > "$OUT/$ym.tmp"
  mv "$OUT/$ym.tmp" "$OUT/$ym.csv"
  rm -f "$RAW/agg_$ym.zip"
  echo "$ym $(wc -l < $OUT/$ym.csv)"
done
