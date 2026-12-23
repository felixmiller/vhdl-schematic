-- 4-bit ALU
-- add, subtract, and, or; with zero flag
library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

entity alu is
  port (a, b : in  std_logic_vector(3 downto 0);
        op   : in  std_logic_vector(1 downto 0);
        y    : out std_logic_vector(3 downto 0);
        zero : out std_logic);
end entity;

architecture rtl of alu is
  signal r : std_logic_vector(3 downto 0);
begin
  process (a, b, op)
  begin
    case op is
      when "00"   => r <= std_logic_vector(unsigned(a) + unsigned(b));
      when "01"   => r <= std_logic_vector(unsigned(a) - unsigned(b));
      when "10"   => r <= a and b;
      when others => r <= a or b;
    end case;
  end process;

  y    <= r;
  zero <= '1' when r = "0000" else '0';
end architecture;
