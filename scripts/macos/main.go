// Each architecture of the universal launcher embeds one intact Thinpack executable.
// Thinpack reads its own file at startup, so it needs a single-architecture file.
package main

import (
	_ "embed"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
)

//go:embed bbq-native
var native []byte

func main() {
	code, err := launch()
	if err != nil {
		os.Stderr.WriteString("BBQ launcher: " + err.Error() + "\n")
		os.Exit(1)
	}
	os.Exit(code)
}

func launch() (int, error) {
	temp, err := filepath.Abs(os.TempDir())
	if err != nil {
		return 1, err
	}
	dir, err := os.MkdirTemp(temp, "bbq-")
	if err != nil {
		return 1, err
	}
	defer os.Remove(dir)
	path := filepath.Join(dir, "bbq")
	defer os.Remove(path)
	if err := os.WriteFile(path, native, 0700); err != nil {
		return 1, err
	}

	signals := make(chan os.Signal, 2)
	signal.Notify(signals, os.Interrupt, syscall.SIGTERM, syscall.SIGHUP)
	defer signal.Stop(signals)
	child, err := os.StartProcess(path, append([]string{path}, os.Args[1:]...), &os.ProcAttr{
		Env:   os.Environ(),
		Files: []*os.File{os.Stdin, os.Stdout, os.Stderr},
	})
	if err != nil {
		return 1, err
	}
	done := make(chan struct{})
	defer close(done)
	go func() {
		for {
			select {
			case sig := <-signals:
				_ = child.Signal(sig)
			case <-done:
				return
			}
		}
	}()
	state, err := child.Wait()
	if err != nil {
		return 1, err
	}
	if status, ok := state.Sys().(syscall.WaitStatus); ok && status.Signaled() {
		return 128 + int(status.Signal()), nil
	}
	return state.ExitCode(), nil
}
