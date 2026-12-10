FROM postgres:15-alpine@sha256:4d19eae3dfa404d597863062ea78fcf2874839e43ea13b5e04716d57aa081c2c AS postgres
FROM frolvlad/alpine-gcc:latest@sha256:60c7ae41f87f3d659a3f342ad7c1712895b98e4fc56b56f5f93843ffe993b941 AS builder
COPY --from=postgres /usr/local/include/postgresql /usr/local/include/postgresql
ADD --checksum=sha256:6f8c375379e629d82c618e6150583a50144dde1417c64e9d1c20e873cf9e8e32 https://raw.githubusercontent.com/eulerto/wal2json/wal2json_2_6/wal2json.c /src/wal2json.c
RUN gcc -O2 -fPIC -shared -I/usr/local/include/postgresql/server /src/wal2json.c -o /src/wal2json.so
FROM postgres
COPY --from=builder /src/wal2json.so /usr/local/lib/postgresql/wal2json.so
