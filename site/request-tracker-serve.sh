#!/usr/bin/env bash

# Request Tracker's own server (rt-server, Starlet with three workers) in its container, as the project's user, on every
# runtime: the DDEV service's command, and on Docker Compose, Podman and Kubernetes the stack's (rt_serve). It waits
# for the project's MariaDB and for the end of the site's database setup (rt-setup-database, which the builder runs in
# this container, then marks done: workspace-request-tracker/setup.done). Written by the Request Tracker builder of the
# workspace; build again rather than editing by hand.

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)" ;
export RT_SITE_CONFIG="${here}/RT_SiteConfig.pm" HOME=/tmp ;
said='' ;
while true ; do
  if [ -f "${here}/setup.done" ] && [ -f "${RT_SITE_CONFIG}" ] && (exec 3<> /dev/tcp/db/3306) 2> /dev/null ; then
    break ;
  fi
  [ -z "${said}" ] && { echo "Request Tracker waits for its database and its setup (rt-setup-database) before its server starts." ; said=1 ; } ;
  sleep 2 ;
done
cd /opt/rt6 || exit 1 ;
# Three workers, each serving 500 requests before a fresh one takes its place: Starlet's 100 turned the workers over every
# few pages (each page brings its styles and scripts), and four that live longer outgrow the 1 GB of the container.
exec perl sbin/rt-server --port 8080 --max-workers 3 --max-reqs-per-child 500
