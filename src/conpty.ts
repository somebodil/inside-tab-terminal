/**
 * The pseudo console of Windows (ConPTY), which only a program can ask for:
 * this one is C#, which the PowerShell that every Windows has compiles and
 * runs (shell.ts), so the plugin carries no binary. The language is the C# 5
 * of Windows PowerShell.
 *
 * It starts the command line in TERMINAL_COMMAND, in the folder TERMINAL_FOLDER, with a console of
 * TERMINAL_COLUMNS by TERMINAL_ROWS, and writes what that shows to its output. Its input comes in
 * frames, a byte and a length of 4 bytes and so many bytes: 0 is typed into
 * the console, 1 is its new size (columns and rows, 2 bytes each), 2 is text
 * that goes in key by key. The end of the input closes the console: that is
 * also all that is heard of an Obsidian that was killed.
 */
export const CONPTY = `
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;

public static class TerminalConsole {
	[StructLayout(LayoutKind.Sequential)] struct Size { public short Columns, Rows; }
	[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Startup {
		public int Length; public string Reserved, Desktop, Title;
		public int X, Y, Width, Height, CountX, CountY, Fill, Flags;
		public short Show, Reserved2; public IntPtr Reserved3, Input, Output, Error;
		public IntPtr Attributes;
	}
	[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Entry {
		public int Length, Usage, ProcessId; public IntPtr Heap; public int Module, Threads, Parent, Priority, Flags;
		[MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string Name;
	}
	[StructLayout(LayoutKind.Explicit, Size = 20)] struct Key {
		[FieldOffset(0)] public ushort Kind; [FieldOffset(4)] public int Down; [FieldOffset(8)] public ushort Times;
		[FieldOffset(10)] public ushort Code; [FieldOffset(14)] public ushort Sign; [FieldOffset(16)] public uint Held;
	}
	[StructLayout(LayoutKind.Sequential)] struct Started { public IntPtr Process, Thread; public int ProcessId, ThreadId; }

	[DllImport("kernel32", SetLastError = true)] static extern bool CreatePipe(out SafeFileHandle read, out SafeFileHandle write, IntPtr security, int size);
	[DllImport("kernel32")] static extern int CreatePseudoConsole(Size size, SafeFileHandle input, SafeFileHandle output, uint flags, out IntPtr console);
	[DllImport("kernel32")] static extern int ResizePseudoConsole(IntPtr console, Size size);
	[DllImport("kernel32")] static extern void ClosePseudoConsole(IntPtr console);
	[DllImport("kernel32", SetLastError = true)] static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
	[DllImport("kernel32", SetLastError = true)] static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr attribute, IntPtr value, IntPtr size, IntPtr previous, IntPtr returned);
	[DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool CreateProcessW(string name, StringBuilder command, IntPtr process, IntPtr thread, bool inherit, uint flags, IntPtr environment, string folder, ref Startup startup, out Started started);
	[DllImport("kernel32", SetLastError = true)] static extern IntPtr CreateToolhelp32Snapshot(uint what, int process);
	[DllImport("kernel32", CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr all, ref Entry entry);
	[DllImport("kernel32", CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr all, ref Entry entry);
	[DllImport("kernel32")] static extern bool CloseHandle(IntPtr handle);
	[DllImport("kernel32")] static extern bool FreeConsole();
	[DllImport("kernel32")] static extern bool AttachConsole(int process);
	[DllImport("kernel32")] static extern int GetConsoleProcessList(int[] processes, int count);
	[DllImport("kernel32", CharSet = CharSet.Unicode)] static extern SafeFileHandle CreateFileW(string name, uint access, uint share, IntPtr security, uint how, uint flags, IntPtr like);
	[DllImport("kernel32")] static extern bool WriteConsoleInputW(SafeFileHandle input, Key[] keys, int count, out int written);
	[DllImport("user32", CharSet = CharSet.Unicode)] static extern short VkKeyScanW(char sign);
	[DllImport("kernel32", SetLastError = true)] static extern bool SetConsoleCtrlHandler(IntPtr handler, bool add);
	[DllImport("kernel32", SetLastError = true)] static extern uint WaitForSingleObject(IntPtr handle, uint time);
	[DllImport("kernel32", SetLastError = true)] static extern bool GetExitCodeProcess(IntPtr process, out int code);

	// What runs in a console that closes is told so, and has five seconds to end.
	const int Patience = 6000;

	static IntPtr console;
	static Started started;
	static readonly object closing = new object();
	static bool closed;
	// What ran in the console when it closed, and how long ago that is.
	static readonly List<Process> inside = new List<Process>();
	static readonly Stopwatch since = new Stopwatch();

	static void Check(bool done) { if (!done) throw new Win32Exception(Marshal.GetLastWin32Error()); }

	// The program that draws the console: Windows starts it as a child of this one.
	static Process Host() {
		Process host = null;
		int self = Process.GetCurrentProcess().Id;
		IntPtr all = CreateToolhelp32Snapshot(2, 0);
		Entry entry = new Entry();
		entry.Length = Marshal.SizeOf(typeof(Entry));
		for (bool more = Process32FirstW(all, ref entry); more; more = Process32NextW(all, ref entry)) {
			if (entry.Parent == self && entry.Name.ToLowerInvariant() == "conhost.exe") host = Held(entry.ProcessId) ?? host;
		}
		CloseHandle(all);
		return host;
	}

	// A process with its handle, which is taken now: the number may be that of another program later.
	static Process Held(int id) {
		try { Process process = Process.GetProcessById(id); IntPtr held = process.Handle; return process; }
		catch (Exception) { return null; /* it has ended meanwhile */ }
	}

	static void EndBy(Process process, long time) {
		try { if (!process.WaitForExit((int)Math.Max(0, time - since.ElapsedMilliseconds))) process.Kill(); }
		catch (Exception) { /* it has ended meanwhile */ }
	}

	// Goes into the console of the shell. One that is only starting is not in it yet.
	static bool Attach() {
		FreeConsole();
		for (int i = 0; i < 100 && WaitForSingleObject(started.Process, 0) != 0; i++) {
			// Ctrl+C there is for the shell, not for this program.
			if (AttachConsole(started.ProcessId)) { SetConsoleCtrlHandler(IntPtr.Zero, true); return true; }
			Thread.Sleep(50);
		}
		return false;
	}

	// Presses a key for each sign of a text.
	static bool Press(string text) {
		lock (closing) {
			if (closed || !Attach()) return false;
			try {
				using (SafeFileHandle input = CreateFileW("CONIN$", 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero)) {
					if (input.IsInvalid) return false;
					for (int from = 0; from < text.Length; from += 1000) {
						Key[] keys = new Key[2 * Math.Min(1000, text.Length - from)];
						for (int i = 0; i < keys.Length; i++) {
							char sign = text[from + i / 2];
							// Its key and what is held with it (Shift, Ctrl), if a keyboard has it.
							short key = sign < 128 ? VkKeyScanW(sign) : (short)0;
							if (key == -1) key = 0;
							keys[i].Kind = keys[i].Times = 1;
							keys[i].Down = 1 - i % 2;
							keys[i].Code = (ushort)(key & 255);
							keys[i].Sign = sign;
							keys[i].Held = ((key & 256) != 0 ? 16u : 0) | ((key & 512) != 0 ? 8u : 0);
						}
						int written;
						if (!WriteConsoleInputW(input, keys, keys.Length, out written)) return from > 0;
					}
					return true;
				}
			} finally { FreeConsole(); }
		}
	}

	// Closes the console, and ends what has not heard it.
	static void Close() {
		lock (closing) {
			if (!closed) {
				closed = true;
				// What is not in it yet would not hear that it closes.
				if (Attach()) {
					int[] ids = new int[256];
					int count = Math.Min(GetConsoleProcessList(ids, ids.Length), ids.Length), self = Process.GetCurrentProcess().Id;
					for (int i = 0; i < count; i++) {
						Process process = ids[i] == self ? null : Held(ids[i]);
						if (process != null) inside.Add(process);
					}
					FreeConsole();
				}
				since.Start();
				// It waits for the program that draws the console, which at times hangs while it ends.
				Thread close = new Thread(delegate() { ClosePseudoConsole(console); });
				close.IsBackground = true;
				close.Start();
			}
		}
		foreach (Process process in inside) EndBy(process, Patience);
	}

	static bool Fill(Stream from, byte[] bytes, int count) {
		for (int got = 0; got < count;) {
			int read = from.Read(bytes, got, count - got);
			if (read <= 0) return false;
			got += read;
		}
		return true;
	}

	static void Type(Stream from, FileStream to) {
		Stopwatch typed = Stopwatch.StartNew();
		try {
			byte[] head = new byte[5];
			while (Fill(from, head, 5)) {
				byte[] bytes = new byte[BitConverter.ToInt32(head, 1)];
				if (!Fill(from, bytes, bytes.Length)) break;
				if (head[0] != 1) {
					// What was typed just before has to be there first: the console has read
					// it after this, and has a moment to take it in.
					if (head[0] == 2 && typed.ElapsedMilliseconds < 200) { to.Flush(true); Thread.Sleep(10); }
					if (head[0] == 2 && Press(Encoding.UTF8.GetString(bytes))) continue;
					to.Write(bytes, 0, bytes.Length);
					to.Flush();
					typed.Restart();
				} else lock (closing) {
					Size size; size.Columns = BitConverter.ToInt16(bytes, 0); size.Rows = BitConverter.ToInt16(bytes, 2);
					if (!closed) ResizePseudoConsole(console, size);
				}
			}
		} catch (IOException) {}
		Close();
	}

	static void Show(Stream from, Stream to) {
		byte[] bytes = new byte[65536];
		bool heard = true;
		try {
			// Read to the end also when nobody takes it any more: a console that cannot write does not close.
			for (int read; (read = from.Read(bytes, 0, bytes.Length)) > 0;) {
				try { if (heard) { to.Write(bytes, 0, read); to.Flush(); } } catch (IOException) { heard = false; }
			}
		} catch (IOException) {}
	}

	static string Take(string name) {
		string value = Environment.GetEnvironmentVariable(name);
		Environment.SetEnvironmentVariable(name, null);
		return value;
	}

	public static int Run() {
		Take("TERMINAL_CONSOLE");
		string command = Take("TERMINAL_COMMAND"), folder = Take("TERMINAL_FOLDER");
		Size size; size.Columns = short.Parse(Take("TERMINAL_COLUMNS")); size.Rows = short.Parse(Take("TERMINAL_ROWS"));
		SafeFileHandle inputRead, inputWrite, outputRead, outputWrite;
		Check(CreatePipe(out inputRead, out inputWrite, IntPtr.Zero, 0));
		Check(CreatePipe(out outputRead, out outputWrite, IntPtr.Zero, 0));
		Marshal.ThrowExceptionForHR(CreatePseudoConsole(size, inputRead, outputWrite, 0, out console));
		Process host = Host();

		IntPtr length = IntPtr.Zero;
		InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref length);
		Startup startup = new Startup();
		startup.Length = Marshal.SizeOf(typeof(Startup));
		// No handles of its own: else the shell writes to the output of this program.
		startup.Flags = 0x100;
		startup.Attributes = Marshal.AllocHGlobal(length);
		Check(InitializeProcThreadAttributeList(startup.Attributes, 1, 0, ref length));
		Check(UpdateProcThreadAttribute(startup.Attributes, 0, (IntPtr)0x20016, console, (IntPtr)IntPtr.Size, IntPtr.Zero, IntPtr.Zero));
		// An app that was started in a group of its own ignores Ctrl+C, and
		// hands that down to all that it starts: here it ends.
		SetConsoleCtrlHandler(IntPtr.Zero, false);
		Check(CreateProcessW(null, new StringBuilder(command), IntPtr.Zero, IntPtr.Zero, false, 0x80000, IntPtr.Zero, folder, ref startup, out started));
		inputRead.Close();
		outputWrite.Close();

		Stream output = Console.OpenStandardOutput();
		Thread show = new Thread(delegate() { Show(new FileStream(outputRead, FileAccess.Read, 1), output); });
		Thread type = new Thread(delegate() { Type(Console.OpenStandardInput(), new FileStream(inputWrite, FileAccess.Write, 1)); });
		show.IsBackground = type.IsBackground = true;
		show.Start();
		type.Start();

		WaitForSingleObject(started.Process, 0xFFFFFFFF);
		int code;
		GetExitCodeProcess(started.Process, out code);
		// What is still to be shown comes while the console closes.
		Close();
		show.Join(2000);
		// Left to itself, one that hangs would stay for good.
		if (host != null) EndBy(host, Patience + 1000);
		return code;
	}
}
`;
