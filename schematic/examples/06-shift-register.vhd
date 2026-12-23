-- 8-bit shift register
-- serial in, parallel out, asynchronous reset
library ieee;
use ieee.std_logic_1164.all;

entity shift_register is
  port (clk, rst, en, din : in  std_logic;
        q                 : out std_logic_vector(7 downto 0));
end entity;

architecture rtl of shift_register is
  signal r : std_logic_vector(7 downto 0);
begin
  process (clk, rst)
  begin
    if rst = '1' then
      r <= (others => '0');
    elsif rising_edge(clk) then
      if en = '1' then
        r <= r(6 downto 0) & din;
      end if;
    end if;
  end process;

  q <= r;
end architecture;
