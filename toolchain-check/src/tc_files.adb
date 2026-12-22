with Ada.Text_IO;  use Ada.Text_IO;
with GNAT.OS_Lib;
with Interfaces.C; use Interfaces.C;
with TC_Report;    use TC_Report;

package body TC_Files is

   procedure Text_IO_Case is
      F    : File_Type;
      Line : String (1 .. 100);
      Last : Natural;
   begin
      Create (F, Out_File, "tc_text.txt");
      Put_Line (F, "first line");
      Put_Line (F, "second" & Integer'Image (42));
      Close (F);

      Open (F, Append_File, "tc_text.txt");
      Put_Line (F, "appended");
      Close (F);

      Open (F, In_File, "tc_text.txt");
      Get_Line (F, Line, Last);
      Check (Line (1 .. Last) = "first line", "Text_IO line 1: " & Line (1 .. Last));
      Get_Line (F, Line, Last);
      Check (Line (1 .. Last) = "second 42", "Text_IO line 2: " & Line (1 .. Last));
      Get_Line (F, Line, Last);
      Check (Line (1 .. Last) = "appended", "Text_IO append: " & Line (1 .. Last));
      Check (End_Of_File (F), "Text_IO end of file");
      Delete (F);
      Check (not GNAT.OS_Lib.Is_Regular_File ("tc_text.txt"),
             "Text_IO.Delete removes the file");

      begin
         Open (F, In_File, "tc_does_not_exist.txt");
         Check (False, "opening a missing file: no exception");
      exception
         when Name_Error =>
            Check (True, "opening a missing file raises Name_Error");
      end;
   end Text_IO_Case;

   procedure OS_Lib_Case is
      use GNAT.OS_Lib;
      Data : constant String :=
        "0123456789abcdef" & ASCII.LF & ASCII.NUL & "x";
      FD   : File_Descriptor;
      N    : Integer;
      Ok   : Boolean;
   begin
      FD := Create_File ("tc_bin.dat", Binary);
      Check (FD /= Invalid_FD, "Create_File");
      N := Write (FD, Data'Address, Data'Length);
      Check (N = Data'Length, "Write returns" & N'Image);
      Close (FD);
      Check (Is_Regular_File ("tc_bin.dat"), "Is_Regular_File");

      FD := Open_Read ("tc_bin.dat", Binary);
      Check (FD /= Invalid_FD, "Open_Read");
      Check (File_Length (FD) = Data'Length,
             "File_Length =" & File_Length (FD)'Image);
      declare
         Buf : String (1 .. Data'Length);
      begin
         N := Read (FD, Buf'Address, Buf'Length);
         Check (N = Buf'Length and then Buf = Data, "Read back the same bytes");
      end;
      Close (FD);

      Delete_File ("tc_bin.dat", Ok);
      Check (Ok and then not Is_Regular_File ("tc_bin.dat"), "Delete_File");

      --  GNAT.Directory_Operations (g-dirope) is not in rts-wasm-emcc-eh:
      --  logged as a runtime gap for milestone 3.
      Check (Normalize_Pathname (".")'Length > 1,
             "Normalize_Pathname (""."") = " & Normalize_Pathname ("."));
      Check (Is_Directory ("."), "Is_Directory (""."")");
      Check (Normalize_Pathname ("a/../b", "/x") = "/x/b",
             "Normalize_Pathname: " & Normalize_Pathname ("a/../b", "/x"));
      declare
         Home : String_Access := Getenv ("HOME");
      begin
         Info ("Getenv (HOME) = """ & Home.all & """");
         Free (Home);
      end;
   end OS_Lib_Case;

   function C_Write (Name, Text : char_array) return int
     with Import, Convention => C, External_Name => "tc_c_write";
   function C_Read_Line (Name : char_array; Buf : out char_array; Len : int)
     return int
     with Import, Convention => C, External_Name => "tc_c_read_line";

   procedure C_Stdio_Case is
      F    : File_Type;
      Line : String (1 .. 100);
      Last : Natural;
      Buf  : char_array (0 .. 99);
      N    : int;
   begin
      N := C_Write (To_C ("tc_c.txt"), To_C ("written by C" & ASCII.LF));
      Check (N = 0, "C fopen/fputs/fclose");
      Open (F, In_File, "tc_c.txt");
      Get_Line (F, Line, Last);
      Check (Line (1 .. Last) = "written by C", "Ada reads what C wrote");
      Delete (F);

      Create (F, Out_File, "tc_ada.txt");
      Put_Line (F, "written by Ada");
      Close (F);
      N := C_Read_Line (To_C ("tc_ada.txt"), Buf, Buf'Length);
      Check (N = 15 and then To_Ada (Buf) = "written by Ada" & ASCII.LF,
             "C reads what Ada wrote");
      Open (F, In_File, "tc_ada.txt");
      Delete (F);
   end C_Stdio_Case;

   procedure Host_Case is
      F    : File_Type;
      Line : String (1 .. 100);
      Last : Natural;
   begin
      Open (F, In_File, "tc_in.txt");
      Get_Line (F, Line, Last);
      Close (F);
      Check (Line (1 .. Last) = "from the host", "read a host file: " & Line (1 .. Last));
      Create (F, Out_File, "tc_host_out.txt");
      Put_Line (F, "from wasm");
      Close (F);
   end Host_Case;
end TC_Files;
