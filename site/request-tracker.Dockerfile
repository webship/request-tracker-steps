# Request Tracker's image for the Webship Workspace (the plugin's request-tracker.Dockerfile), built by its builder with
# RT's code at the pinned commit as its context (with RT's own .tag file, which names the release): Debian 13 (trixie)
# at a dated tag, the Perl modules Debian ships for its own request-tracker5 package from apt, the rest through RT's own
# `make fixdeps` (cpanm, without their tests), RT's configure for MariaDB and its standalone server, `make install` into
# /opt/rt6. RT runs as the project's user, so its installed files are readable by any user; the site's own settings
# (with the database's password) are the project's file, read through RT_SITE_CONFIG. msmtp hands RT's mail to the
# stack's mail catcher.
FROM debian:trixie-20261123

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential autoconf make perl cpanminus libmariadb-dev \
      mariadb-client libssl-dev libexpat1-dev zlib1g-dev ca-certificates curl git procps msmtp \
 && pkgs="$(apt-cache depends --recurse --no-recommends --no-suggests --no-conflicts --no-breaks --no-replaces --no-enhances request-tracker5 \
      | sed -n 's/^ *Depends: \(lib[a-z0-9.+-]*-perl\)$/\1/p' | sort -u)" \
 && apt-get install -y --no-install-recommends ${pkgs} \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /usr/src/rt
COPY . /usr/src/rt
RUN autoconf \
 && ./configure --prefix=/opt/rt6 --with-db-type=MariaDB --with-web-handler=standalone \
      --with-web-user=www-data --with-web-group=www-data --with-rt-group=www-data --with-bin-owner=root --with-libs-owner=root --with-libs-group=www-data \
 && RT_FIX_DEPS_CMD='cpanm --notest --quiet' make fixdeps \
 && make testdeps \
 && make install \
 && chmod -R a+rX /opt/rt6 \
 && rm -rf /root/.cpanm /usr/src/rt
WORKDIR /opt/rt6
