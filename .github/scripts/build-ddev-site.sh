#!/usr/bin/env bash
# Build the test site of this pack in a DDEV project, as the Webship Workspace's Request Tracker plugin builds one:
# Request Tracker 6.0.4 from its code at the commit pinned below, in an image built from the plugin's Dockerfile when
# the tag is missing (about 10 minutes the first time), as a DDEV service on MariaDB 11.4, its database set up by RT's
# own rt-setup-database (root's password from a file only the owner reads, removed after), the queues with their groups
# and rights, the accounts of the suite and the sample tickets the features read. It is what CI runs; on a machine with
# Docker and DDEV it makes the same site.
#
#   SITE_DIR=<folder>   where the project goes (default: ../request-tracker-site beside the pack)
#   COUNTS_ONLY=1       build nothing: print what the site holds, one count a line (a run must leave them as it found them)
#   TIDY_ONLY=1         build nothing: remove the tickets a run left ("Webship test …") with RT's own shredder (a run
#                       deletes what it made through REST2, which RT keeps as deleted; this takes it away)
#
# The site answers at https://requesttrackersteps.ddev.site, the address cucumber.js opens by default.
set -euo pipefail

PACK="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SITE_DIR="${SITE_DIR:-${PACK}/../request-tracker-site}"
NAME=requesttrackersteps
URL="https://${NAME}.ddev.site"
COMMIT=dd5c5ab2b7037173325fb96e9d15aeb897821e2c
IMAGE="webship-request-tracker:6.0.4-${COMMIT:0:12}"
FILES=workspace-request-tracker
PASSWORD='dD.123123ddd'

# The site script, with RT's own objects in its container; what is piped in reaches it.
site() {
  ( cd "${SITE_DIR}" && ddev exec -s request-tracker "cd /opt/rt6 && RT_SITE_CONFIG=/var/www/html/${FILES}/RT_SiteConfig.pm HOME=/tmp perl /var/www/html/${FILES}/request-tracker-site.pl $*" )
}

if [ "${COUNTS_ONLY:-}" = 1 ] ; then
  site counts < /dev/null | tr -d '\r' | grep '^{' | python3 -c 'import json, sys; [print("%s: %s" % kv) for kv in sorted(json.load(sys.stdin).items())]'
  exit 0
fi
if [ "${TIDY_ONLY:-}" = 1 ] ; then
  echo '{}' | site tidy
  exit 0
fi

mkdir -p "${SITE_DIR}/${FILES}/var/mason_data" "${SITE_DIR}/${FILES}/var/session_data" "${SITE_DIR}/.ddev"
SITE_DIR="$(cd "${SITE_DIR}" && pwd)"
cd "${SITE_DIR}"

echo "Fetching Request Tracker 6.0.4 (${COMMIT:0:12})."
mkdir -p rt-source
( cd rt-source && { [ -d .git ] || { git init -q && git remote add origin https://github.com/bestpractical/rt.git ; } ; } \
  && for i in 1 2 3 4 5 ; do timeout 300 git -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=60 fetch -q --depth 1 origin "${COMMIT}" && break ; [ "${i}" = 5 ] && exit 1 ; sleep 5 ; done \
  && git checkout -q FETCH_HEAD && test "$(git rev-parse HEAD)" = "${COMMIT}" && printf 'rt-6.0.4' > .tag )

if docker image inspect "${IMAGE}" > /dev/null 2>&1 ; then
  echo "Request Tracker's image ${IMAGE} is there: no build."
else
  echo "Building Request Tracker's image ${IMAGE}: about 10 minutes the first time."
  docker build -q -t "${IMAGE}" -f "${PACK}/site/request-tracker.Dockerfile" rt-source > /dev/null
fi

ddev config --project-type=generic --project-name="${NAME}" --database=mariadb:11.4 < /dev/null
cp "${PACK}/site/request-tracker-site.pl" "${PACK}/site/request-tracker-serve.sh" "${FILES}/"
cp "${PACK}/site/docker-compose.request-tracker.yaml" .ddev/
printf 'REQUEST_TRACKER_IMAGE=%s\n' "${IMAGE}" > .ddev/.env
( umask 077 && cat > "${FILES}/RT_SiteConfig.pm" <<PERLEOF
Set(\$rtname, '${NAME}');
Set(\$Organization, 'example.com');
Set(\$WebDomain, '${NAME}.ddev.site');
Set(\$WebPort, 443);
Set(\$WebPath, '');
Set(\$WebBaseURL, '${URL}');
Set(\$CanonicalizeRedirectURLs, 1);
Set(\$DatabaseType, 'mysql');
Set(\$DatabaseHost, 'db');
Set(\$DatabasePort, 3306);
Set(\$DatabaseName, 'db');
Set(\$DatabaseUser, 'db');
Set(\$DatabasePassword, 'db');
Set(\$MasonDataDir, '/var/www/html/${FILES}/var/mason_data');
Set(\$MasonSessionDir, '/var/www/html/${FILES}/var/session_data');
Set(\$LogToSTDERR, 'error');
Set(\$LogToSyslog, undef);
Set(\$CorrespondAddress, 'rt@example.com');
Set(\$CommentAddress, 'rt-comment@example.com');
Set(\$MailCommand, 'sendmailpipe');
Set(\$SendmailPath, '/usr/bin/msmtp');
Set(\$SendmailArguments, '--host=web --port=1025 --from=rt@example.com -t');
1;
PERLEOF
)

echo "Starting the project."
ddev start -y < /dev/null

echo "Setting Request Tracker's database up with its own rt-setup-database."
secret() { head -c 96 /dev/urandom | base64 -w0 | tr -dc 'A-Za-z0-9' | head -c "$1" ; }
( umask 077 && printf 'Aa1.%s\n' "$(secret 24)" > "${FILES}/root-password" )
status=0
( umask 077 && ddev exec -s request-tracker "cd /opt/rt6 && RT_SITE_CONFIG=/var/www/html/${FILES}/RT_SiteConfig.pm HOME=/tmp perl sbin/rt-setup-database --action init --skip-create --root-password-file /var/www/html/${FILES}/root-password" < /dev/null > "${FILES}/setup.log" 2>&1 ) || status=$?
ROOT="$(cat "${FILES}/root-password")" ; rm -f "${FILES}/root-password"
if [ "${status}" -ne 0 ] || ! grep -q 'Done inserting data' "${FILES}/setup.log" ; then
  echo "rt-setup-database did not end well; the end of what it said:"
  grep -v -F -e "${ROOT}" "${FILES}/setup.log" | tail -n 25
  exit 1
fi
ROOT=''
# The server starts once the setup is done (request-tracker-serve.sh waits for this mark).
date -u +%FT%TZ > "${FILES}/setup.done"
for attempt in $(seq 1 100) ; do
  code="$(ddev exec "curl -s -o /dev/null -m 15 -w '%{http_code}' http://request-tracker:8080/NoAuth/Login.html" < /dev/null 2>/dev/null | tr -d '\r' | tail -1 || true)"
  [ "${code}" = 200 ] && break
  [ "${attempt}" = 100 ] && { echo "Request Tracker did not answer (${code:-none})." ; ddev logs -s request-tracker --tail 60 < /dev/null || true ; exit 1 ; }
  sleep 3
done

# The queues with their groups and rights, the accounts of the suite, the sample tickets.
GROUP_NAMES='{"owners": "Webship owners", "developers": "Webship developers", "requesters": "Webship requesters", "viewers": "Webship viewers"}'
RT_GROUPS="${GROUP_NAMES}" python3 -c '
import json, os
print(json.dumps({"queue": "Webship site", "private": "Webship private", "description": "The queue the scenarios work in.",
      "groups": json.loads(os.environ["RT_GROUPS"]), "custom_field": {"name": "Area", "values": ["Interface", "Back end"]}}))' | site queue
RT_GROUPS="${GROUP_NAMES}" python3 - "${PASSWORD}" <<'PYEOF' | site accounts
import json, os, sys
accounts = [{'login': r, 'email': f'{r}@example.com', 'password': sys.argv[1], 'realname': f'{r.capitalize()} Test', 'role': r}
            for r in ['owner', 'developer', 'requester', 'viewer']]
print(json.dumps({'queue': 'Webship site', 'groups': json.loads(os.environ['RT_GROUPS']), 'accounts': accounts}))
PYEOF
site sample < "${PACK}/site/sample.json"
echo '{}' | site list

echo "The site: ${URL}"
[ -n "${GITHUB_ENV:-}" ] && echo "LAUNCH_URL=${URL}" >> "${GITHUB_ENV}"
exit 0
