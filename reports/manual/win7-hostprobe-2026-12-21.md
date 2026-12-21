# Windows 7 host probe — 2026-12-21T16:46:18Z

host `azusa@192.168.0.107` · dest `D:\Code\kimi-code-win7` · installer `kimi-code-win7-0.1.0+upstream-1.8.0.canary.20261221034113.9d2c7ea-win-x64.exe`

## facts

```
Microsoft Windows [Version 6.1.7601]
arch=AMD64 
sp=%SERVICEPACKMAJORVERSION%
```

## snapshot

```
== [snapshot] identity surfaces that must not be shared ==
OFFICIAL_HOME present: C:\Users\azusa\.kimi-code
COMMUNITY_HOME absent
-- uninstall entries mentioning Kimi --
-- protocol handlers --
kimi-code registered
kimi-code-community not registered
```

## install

```
== [install] silent per-user install of the community build ==
installer_exit=0
OK exe: C:\Users\azusa\AppData\Local\Programs\KimiCodeCommunity\KimiCodeCommunity.exe
-- compat kit next to the exe --
api-ms-win-core-synch-l1-2-0.dll
bcryptprimitives.dll
win7fixups.dll
```

## launch

```
== [launch] run in the interactive session (SSH is session 0 on Windows) ==
INFO: No tasks are running which match the specified criteria.
-- is the compat kit loaded into the process? --
WARNING: Task may not run because /ST is earlier than current time.
ERROR: Input redirection is not supported, exiting the process immediately.
```

## fingerprint

```
== [fingerprint] official vs community state ==
Read from remote host 192.168.0.107: Connection reset by peer
client_loop: send disconnect: Connection reset by peer
```

## collect

```
ssh: connect to host 192.168.0.107 port 22: Connection timed out
```

## cleanup

```
ssh: connect to host 192.168.0.107 port 22: Connection timed out
```
