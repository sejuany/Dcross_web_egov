#!/bin/sh
set -eu
cd "$(dirname "$0")"
# 환경변수가 없으면 Java 설정과 같은 형식의 local.env에서 토큰만 읽는다.
if [ -z "${NEWCAR_OCR_TOKEN:-}" ] && [ -r local.env ]; then
    NEWCAR_OCR_TOKEN=$(sed -n 's/^[[:space:]]*newcar\.ocr\.token[[:space:]]*=[[:space:]]*//p' local.env | tr -d '\r')
fi
: "${NEWCAR_OCR_TOKEN:?Set NEWCAR_OCR_TOKEN or newcar.ocr.token in local.env; Java must use the same token}"
case "$NEWCAR_OCR_TOKEN" in
    *[!A-Za-z0-9_-]*) printf 'Invalid OCR token format.\n' >&2; exit 1 ;;
esac
if [ "${#NEWCAR_OCR_TOKEN}" -lt 32 ] || [ "${#NEWCAR_OCR_TOKEN}" -gt 128 ]; then
    printf 'OCR token must be 32 to 128 characters.\n' >&2
    exit 1
fi
export NEWCAR_OCR_TOKEN

python_bin="${NEWCAR_OCR_PYTHON:-.venv/bin/python}"
command -v "$python_bin" >/dev/null || {
    printf 'OCR Python not found: %s\n' "$python_bin" >&2
    exit 1
}
model_dir="${NEWCAR_OCR_MODEL_DIR:-models/korean_PP-OCRv5_mobile_rec}"
if [ ! -r "$model_dir/inference.pdiparams" ]; then
    printf 'OCR model not found: %s\n' "$model_dir" >&2
    exit 1
fi

# 동시에 두 번 실행해도 한 번만 재시작한다. 새 Python에는 잠금 FD를 넘기지 않는다.
mkdir -p logs
exec 9>logs/ocr_start.lock
if ! flock -n 9; then
    printf 'Could not acquire the OCR restart lock.\n' >&2
    exit 1
fi

ocr_dir=$(pwd -P)
is_local_ocr() {
    [ "$(readlink -f "/proc/$1/cwd" 2>/dev/null)" = "$ocr_dir" ] || return 1
    case "$(readlink "/proc/$1/exe" 2>/dev/null)" in
        */python|*/python[0-9]*) ;;
        *) return 1 ;;
    esac
    grep -zFqx -e newcar_ocr.py -e "$ocr_dir/newcar_ocr.py" "/proc/$1/cmdline" 2>/dev/null
}

# 이전 버전의 무PID 실행도 찾아서, 현재 계정·폴더의 OCR에만 정상 종료를 요청한다.
ocr_pids=$(pgrep -u "$(id -u)" -f '[n]ewcar_ocr\.py' || [ "$?" -eq 1 ])
for pid in $ocr_pids; do
    is_local_ocr "$pid" || continue
    printf 'Stopping OCR (PID %s).\n' "$pid"
    if ! kill -TERM "$pid" && is_local_ocr "$pid"; then
        exit 1
    fi
    remaining=60
    while is_local_ocr "$pid"; do
        if [ "$remaining" -eq 0 ]; then
            printf 'OCR (PID %s) did not stop. Restart canceled.\n' "$pid" >&2
            exit 1
        fi
        sleep 1
        remaining=$((remaining - 1))
    done
done

# PuTTY 접속 종료 후에도 OCR을 실행하고 시작 로그를 같은 폴더에 남긴다.
nohup "$python_bin" newcar_ocr.py >> logs/ocr_start.log 2>&1 < /dev/null 9>&- &
started_pid=$!
# 다음 재시작이 들어오기 전에 새 PID가 Python OCR로 전환됐는지 확인한다.
remaining=10
while ! is_local_ocr "$started_pid"; do
    if [ "$remaining" -eq 0 ] || ! kill -0 "$started_pid" 2>/dev/null; then
        printf 'OCR did not start. Check logs/ocr_start.log.\n' >&2
        exit 1
    fi
    sleep 1
    remaining=$((remaining - 1))
done
printf 'OCR start requested (PID %s). Check logs/ocr_start.log for readiness.\n' "$started_pid"
