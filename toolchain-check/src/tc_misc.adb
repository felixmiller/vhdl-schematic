with Ada.Calendar;
with Ada.Command_Line;
with Interfaces;   use Interfaces;
with Interfaces.C;
with TC_Report;    use TC_Report;

package body TC_Misc is

   procedure Images is
      Min : constant Long_Long_Integer := Long_Long_Integer'First;
      U   : constant Unsigned_64 := Unsigned_64'Last;
   begin
      Check (Long_Long_Integer'Image (Min) = "-9223372036854775808",
             "Long_Long_Integer'Image: " & Long_Long_Integer'Image (Min));
      Check (Long_Long_Integer'Value ("123456789012") = 123456789012,
             "Long_Long_Integer'Value");
      Check (U'Image = " 18446744073709551615", "Unsigned_64'Image:" & U'Image);
      Check (Integer'Image (-17) = "-17", "Integer'Image");
      Check (Long_Float'Value ("3.25e2") = 325.0, "Long_Float'Value");
      Check (Long_Float'Image (1.5) = " 1.50000000000000E+00",
             "Long_Float'Image:" & Long_Float'Image (1.5));
      Info ("Standard'Address_Size =" & Standard'Address_Size'Image
            & ", Long_Integer'Size =" & Long_Integer'Size'Image);
   end Images;

   procedure Calendar is
      use Ada.Calendar;
      T1 : constant Time := Clock;
      X  : Long_Float := 1.0;
      T2 : Time;
   begin
      for I in 1 .. 2_000_000 loop
         X := X * 1.000_000_1;
      end loop;
      T2 := Clock;
      Check (Year (T1) >= 2025, "Clock year:" & Year (T1)'Image);
      Check (T2 >= T1, "Clock is monotonic here");
      Info ("2M multiplications took" & Duration'Image (T2 - T1) & " s"
            & (if X > 0.0 then "" else "!"));
   end Calendar;

   procedure Exit_Status is
   begin
      Ada.Command_Line.Set_Exit_Status (3);
   end Exit_Status;

   --  An int-returning C function imported as a procedure, a pattern to
   --  look for in GHDL.  On wasm the signatures differ.
   procedure Puts (S : Interfaces.C.char_array)
     with Import, Convention => C, External_Name => "puts";

   procedure Sig_Mismatch is
   begin
      Puts (Interfaces.C.To_C ("  info    puts called as a procedure"));
      Check (True, "call returned");
   end Sig_Mismatch;
end TC_Misc;
